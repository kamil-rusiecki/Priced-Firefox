'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const CC = require('../src/background/rates.js');

const fixtureA = require('./fixtures/nbp-a.json');
const fixtureB = require('./fixtures/nbp-b.json');
const HOUR = 3600 * 1000;

function memoryStorage(initial) {
  const data = Object.assign({}, initial);
  return {
    data,
    async get(key) { return key in data ? { [key]: data[key] } : {}; },
    async set(obj) { Object.assign(data, obj); },
  };
}

function jsonResponse(body) {
  return { ok: true, status: 200, json: async () => body };
}

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push(url);
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

const okFetch = () =>
  fakeFetch((url) => jsonResponse(url.includes('/tables/A/') ? fixtureA : fixtureB));
const failingFetch = () => fakeFetch(async () => { throw new Error('offline'); });
const tick = () => new Promise((r) => setTimeout(r, 0));

function cacheAt(fetchedAt) {
  return {
    rates: {
      fetchedAt,
      A: { effectiveDate: '2026-11-20', no: 'old', rates: { USD: 4.1 } },
      B: { effectiveDate: '2026-11-18', no: 'oldB', rates: { AED: 1.1 } },
    },
  };
}

test('no cache: downloads tables A and B and stores them', async () => {
  const storage = memoryStorage();
  const fetch = okFetch();
  const store = CC.createRatesStore({ storage, fetch, now: () => 1000 });
  const { cache, stale } = await store.ensureRates();
  assert.equal(stale, false);
  assert.equal(fetch.calls.length, 2);
  assert.ok(fetch.calls.every((u) => u.startsWith('https://api.nbp.pl/api/exchangerates/tables/')));
  assert.equal(cache.A.effectiveDate, fixtureA[0].effectiveDate);
  assert.equal(cache.B.effectiveDate, fixtureB[0].effectiveDate);
  assert.equal(typeof cache.A.rates.USD, 'number');
  assert.equal(storage.data.rates.fetchedAt, 1000);
});

test('fresh cache: no download', async () => {
  const t0 = 10 * HOUR;
  const storage = memoryStorage(cacheAt(t0));
  const fetch = okFetch();
  const store = CC.createRatesStore({ storage, fetch, now: () => t0 + HOUR });
  const { cache } = await store.ensureRates();
  assert.equal(fetch.calls.length, 0);
  assert.equal(cache.A.no, 'old');
});

test('older than 6 h but usable: answers from cache at once, refreshes in background', async () => {
  const t0 = 10 * HOUR;
  const storage = memoryStorage(cacheAt(t0));
  const fetch = okFetch();
  const store = CC.createRatesStore({ storage, fetch, now: () => t0 + 10 * HOUR });
  const { cache, stale } = await store.ensureRates();
  assert.equal(cache.A.no, 'old');
  assert.equal(stale, false);
  await tick(); await tick(); await tick();
  assert.equal(fetch.calls.length, 2);
  assert.equal(storage.data.rates.A.effectiveDate, fixtureA[0].effectiveDate);
});

test('too old and offline: falls back to the old cache marked stale', async () => {
  const t0 = 10 * HOUR;
  const storage = memoryStorage(cacheAt(t0));
  const store = CC.createRatesStore({ storage, fetch: failingFetch(), now: () => t0 + 100 * HOUR });
  const { cache, stale } = await store.ensureRates();
  assert.equal(stale, true);
  assert.equal(cache.A.no, 'old');
});

test('no cache and offline: throws no-rates', async () => {
  const store = CC.createRatesStore({ storage: memoryStorage(), fetch: failingFetch(), now: () => 0 });
  await assert.rejects(store.ensureRates(), /no-rates/);
});

test('table B failing keeps the previous table B', async () => {
  const t0 = 10 * HOUR;
  const storage = memoryStorage(cacheAt(t0));
  const fetch = fakeFetch(async (url) => {
    if (url.includes('/tables/B/')) return { ok: false, status: 503, json: async () => null };
    return jsonResponse(fixtureA);
  });
  const store = CC.createRatesStore({ storage, fetch, now: () => t0 + 100 * HOUR });
  const { cache, stale } = await store.ensureRates();
  assert.equal(stale, false);
  assert.equal(cache.A.effectiveDate, fixtureA[0].effectiveDate);
  assert.equal(cache.B.no, 'oldB');
});

test('download timeout counts as a failure', async () => {
  const fetch = fakeFetch((url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const store = CC.createRatesStore({
    storage: memoryStorage(), fetch, now: () => 0, config: { timeoutMs: 20 },
  });
  await assert.rejects(store.ensureRates(), /no-rates/);
});

test('after a failure there is no new attempt for 5 minutes', async () => {
  let t = 0;
  const fetch = failingFetch();
  const store = CC.createRatesStore({ storage: memoryStorage(), fetch, now: () => t });
  await assert.rejects(store.ensureRates(), /no-rates/);
  const callsAfterFirst = fetch.calls.length;
  t = 60 * 1000;
  await assert.rejects(store.ensureRates(), /no-rates/);
  assert.equal(fetch.calls.length, callsAfterFirst);
  t = 6 * 60 * 1000;
  await assert.rejects(store.ensureRates(), /no-rates/);
  assert.ok(fetch.calls.length > callsAfterFirst);
});

test('force refresh ignores a fresh cache', async () => {
  const t0 = 10 * HOUR;
  const storage = memoryStorage(cacheAt(t0));
  const fetch = okFetch();
  const store = CC.createRatesStore({ storage, fetch, now: () => t0 + 1000 });
  const { cache } = await store.ensureRates({ force: true });
  assert.equal(fetch.calls.length, 2);
  assert.equal(cache.A.effectiveDate, fixtureA[0].effectiveDate);
});

test('concurrent requests share one download', async () => {
  const fetch = okFetch();
  const store = CC.createRatesStore({ storage: memoryStorage(), fetch, now: () => 0 });
  await Promise.all([store.ensureRates(), store.ensureRates(), store.ensureRates()]);
  assert.equal(fetch.calls.length, 2);
});

test('malformed table is rejected', () => {
  assert.throws(() => CC.parseNbpTable({}), /bad-table/);
  assert.throws(() => CC.parseNbpTable([{ rates: [] }]), /bad-table/);
});
