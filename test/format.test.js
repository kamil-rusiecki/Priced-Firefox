'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const CC = require('../src/shared/format.js');
require('../src/background/rates.js');

const A = CC.parseNbpTable(require('./fixtures/nbp-a.json'));
const B = CC.parseNbpTable(require('./fixtures/nbp-b.json'));
const index = CC.buildRateIndex({ fetchedAt: 0, A, B });

const nbsp = (s) => s.replace(/[  ]/g, ' ');
const close = (a, b) => Math.abs(a - b) < 1e-9;

test('index excludes XDR and coarsely rounded rates, keeps the rest', () => {
  assert.ok(!index.rates.has('XDR'));
  for (const code of ['MGA', 'VES', 'LBP', 'IRR']) assert.ok(!index.rates.has(code), code);
  for (const code of ['PLN', 'USD', 'EUR', 'PHP', 'ETB', 'HUF', 'IDR', 'KRW', 'CLP', 'VND', 'AED']) {
    assert.ok(index.rates.has(code), code);
  }
  assert.equal(index.rates.get('USD').table, 'A');
  assert.equal(index.rates.get('AED').table, 'B');
  assert.equal(index.dateA, A.effectiveDate);
  assert.equal(index.dateB, B.effectiveDate);
});

test('table A wins over table B for the same code', () => {
  const idx = CC.buildRateIndex({
    fetchedAt: 0,
    A: { effectiveDate: '2026-01-02', rates: { USD: 4 } },
    B: { effectiveDate: '2025-12-31', rates: { USD: 3.5, AED: 1.1 } },
  });
  assert.equal(idx.rates.get('USD').mid, 4);
  assert.equal(idx.rates.get('USD').table, 'A');
});

test('convert through PLN', () => {
  const usd = A.rates.USD;
  const eur = A.rates.EUR;
  const r = CC.convert(50, 'USD', 'PLN', index);
  assert.ok(close(r.value, 50 * usd));
  assert.equal(r.weekly, false);
  assert.equal(r.rateDate, A.effectiveDate);

  assert.ok(close(CC.convert(100, 'EUR', 'USD', index).value, (100 * eur) / usd));
  assert.ok(close(CC.convert(100, 'PLN', 'EUR', index).value, 100 / eur));
});

test('table B currencies are flagged weekly and carry the B date', () => {
  const r = CC.convert(100, 'AED', 'PLN', index);
  assert.equal(r.weekly, true);
  assert.equal(r.rateDate, B.effectiveDate);
  const back = CC.convert(100, 'EUR', 'AED', index);
  assert.equal(back.weekly, true);
});

test('unsupported currencies return null', () => {
  assert.equal(CC.convert(1, 'XDR', 'PLN', index), null);
  assert.equal(CC.convert(1, 'IRR', 'PLN', index), null);
  assert.equal(CC.convert(1, 'USD', 'ABC', index), null);
});

test('formatMoney uses the locale and the currency’s own decimals', () => {
  assert.equal(nbsp(CC.formatMoney(203.77, 'PLN', 'pl-PL')), '203,77 zł');
  assert.equal(nbsp(CC.formatMoney(1234.5, 'USD', 'en-US')), '$1,234.50');
  assert.equal(nbsp(CC.formatMoney(1234.4, 'JPY', 'en-US')), '¥1,234');
  assert.equal(nbsp(CC.formatMoney(50, 'USD', 'pl-PL', 'code')), '50,00 USD');
  assert.equal(nbsp(CC.formatMoney(0.0022282, 'PLN', 'pl-PL')), '0,0022 zł');
});

test('formatDate', () => {
  assert.equal(CC.formatDate('2026-11-27', 'pl-PL'), '27.11.2026');
  assert.equal(CC.formatDate('2026-11-27', 'en-US'), '11/27/2026');
  assert.equal(CC.formatDate(null, 'pl-PL'), '');
});

test('supportedCurrencies is sorted and includes PLN', () => {
  const list = CC.supportedCurrencies(index);
  assert.ok(list.includes('PLN'));
  assert.deepEqual(list, [...list].sort());
});
