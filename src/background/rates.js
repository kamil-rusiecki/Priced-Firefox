/*
 * Priced — NBP exchange rate tables: download, cache in storage.local,
 * refresh. Dependencies are injected so the logic runs under Node tests.
 *
 * Freshness policy:
 *   younger than 6 h  → use as is
 *   younger than 72 h → use immediately, refresh in the background
 *   older / missing   → wait for a download (8 s timeout); on failure fall back
 *                       to the old cache marked `stale`
 * After a failed download no new attempt is made for 5 minutes.
 */
(function (root) {
  'use strict';

  const NS = (root.Priced = root.Priced || {});

  const STORAGE_KEY = 'rates';
  const tableUrl = (t) => `https://api.nbp.pl/api/exchangerates/tables/${t}/?format=json`;

  const DEFAULTS = {
    refreshAfterMs: 6 * 3600 * 1000,
    usableForMs: 72 * 3600 * 1000,
    timeoutMs: 8000,
    retryAfterFailureMs: 5 * 60 * 1000,
  };

  function parseTable(json) {
    const t = Array.isArray(json) ? json[0] : null;
    if (!t || !Array.isArray(t.rates) || typeof t.effectiveDate !== 'string') {
      throw new Error('bad-table');
    }
    const rates = {};
    for (const r of t.rates) {
      if (r && typeof r.code === 'string' && typeof r.mid === 'number') {
        rates[r.code.toUpperCase()] = r.mid;
      }
    }
    return { effectiveDate: t.effectiveDate, no: t.no || null, rates };
  }

  function createRatesStore(deps) {
    const storage = deps.storage;
    const fetchImpl = deps.fetch;
    const now = deps.now || Date.now;
    const cfg = Object.assign({}, DEFAULTS, deps.config || {});

    let inflight = null;
    let lastFailureAt = -Infinity;

    async function getCached() {
      const o = await storage.get(STORAGE_KEY);
      const c = o && o[STORAGE_KEY];
      return c && c.A && typeof c.fetchedAt === 'number' ? c : null;
    }

    async function fetchTable(letter) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
      try {
        const res = await fetchImpl(tableUrl(letter), {
          signal: ctrl.signal,
          cache: 'no-store',
          credentials: 'omit',
        });
        if (!res.ok) throw new Error(`http-${res.status}`);
        return parseTable(await res.json());
      } finally {
        clearTimeout(timer);
      }
    }

    function refresh(previous) {
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const [a, b] = await Promise.allSettled([fetchTable('A'), fetchTable('B')]);
          if (a.status !== 'fulfilled') throw a.reason;
          const next = {
            fetchedAt: now(),
            A: a.value,
            B: b.status === 'fulfilled' ? b.value : (previous && previous.B) || null,
          };
          await storage.set({ [STORAGE_KEY]: next });
          return next;
        } catch (err) {
          lastFailureAt = now();
          throw err;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    }

    /** → { cache, stale } ; throws Error('no-rates') when nothing is usable. */
    async function ensureRates(options) {
      const force = !!(options && options.force);
      const cached = await getCached();
      const age = cached ? now() - cached.fetchedAt : Infinity;
      const validAge = age >= 0; // a clock moved backwards → treat as old
      const coolingDown = now() - lastFailureAt < cfg.retryAfterFailureMs;

      if (!force && cached && validAge && age < cfg.refreshAfterMs) {
        return { cache: cached, stale: false };
      }
      if (!force && cached && validAge && age < cfg.usableForMs) {
        if (!coolingDown) refresh(cached).catch(() => {});
        return { cache: cached, stale: false };
      }
      if (!force && coolingDown) {
        if (cached) return { cache: cached, stale: true };
        throw new Error('no-rates');
      }
      try {
        return { cache: await refresh(cached), stale: false };
      } catch (_) {
        if (cached) return { cache: cached, stale: true };
        throw new Error('no-rates');
      }
    }

    return { ensureRates, getCached };
  }

  Object.assign(NS, { createRatesStore, parseNbpTable: parseTable, RATES_STORAGE_KEY: STORAGE_KEY });

  if (typeof module !== 'undefined' && module.exports) module.exports = NS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
