/*
 * Priced — conversion through PLN and formatting. Pure functions.
 */
(function (root) {
  'use strict';

  const NS = (root.Priced = root.Priced || {});

  // Not a currency people price things in.
  const EXCLUDED = new Set(['XDR']);
  // NBP quotes most rates to at least 4 decimal places but drops trailing
  // zeros in JSON (0.0640 → 0.064). Some tiny table B rates are rounded so
  // hard (MGA 0.0009, IRR 0.0000021) that conversions would be off by
  // several percent; those currencies are treated as unsupported.
  const MIN_QUOTED_DECIMALS = 4;
  const MAX_RELATIVE_ROUNDING_ERROR = 0.005;

  function decimalsOf(n) {
    const s = String(n);
    const exp = s.match(/^(\d+)(?:\.(\d+))?e-(\d+)$/);
    if (exp) return Number(exp[3]) + (exp[2] ? exp[2].length : 0);
    const dot = s.indexOf('.');
    return dot === -1 ? 0 : s.length - dot - 1;
  }

  function isUsableRate(code, mid) {
    if (EXCLUDED.has(code)) return false;
    if (typeof mid !== 'number' || !Number.isFinite(mid) || mid <= 0) return false;
    const decimals = Math.max(MIN_QUOTED_DECIMALS, decimalsOf(mid));
    const roundingError = 0.5 * Math.pow(10, -decimals);
    return roundingError / mid <= MAX_RELATIVE_ROUNDING_ERROR;
  }

  /**
   * cache = { fetchedAt, A: {effectiveDate, rates:{CODE: mid}}, B: {...}|null }
   * → { rates: Map(code → {mid, table}), dateA, dateB, fetchedAt }
   */
  function buildRateIndex(cache) {
    const rates = new Map([['PLN', { mid: 1, table: null }]]);
    const add = (table, letter) => {
      if (!table || !table.rates) return;
      for (const [code, mid] of Object.entries(table.rates)) {
        if (rates.has(code) || !isUsableRate(code, mid)) continue;
        rates.set(code, { mid, table: letter });
      }
    };
    add(cache && cache.A, 'A');
    add(cache && cache.B, 'B');
    return {
      rates,
      dateA: (cache && cache.A && cache.A.effectiveDate) || null,
      dateB: (cache && cache.B && cache.B.effectiveDate) || null,
      fetchedAt: (cache && cache.fetchedAt) || null,
    };
  }

  function supportedCurrencies(index) {
    return [...index.rates.keys()].sort();
  }

  /** → { value, from, to, rateDate, weekly } or null when a rate is missing. */
  function convert(amount, from, to, index) {
    const a = index.rates.get(from);
    const b = index.rates.get(to);
    if (!a || !b || !Number.isFinite(amount)) return null;
    const value = (amount * a.mid) / b.mid;
    const weekly = a.table === 'B' || b.table === 'B';
    return { value, from, to, rateDate: weekly ? index.dateB : index.dateA, weekly };
  }

  function formatMoney(value, currency, locale, display) {
    const options = { style: 'currency', currency, currencyDisplay: display || 'symbol' };
    const abs = Math.abs(value);
    if (abs > 0 && abs < 0.01) options.maximumSignificantDigits = 2;
    try {
      return new Intl.NumberFormat(locale || undefined, options).format(value);
    } catch (_) {
      return `${value.toFixed(2)} ${currency}`;
    }
  }

  function formatDate(isoDate, locale) {
    if (!isoDate) return '';
    const d = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return isoDate;
    try {
      return new Intl.DateTimeFormat(locale || undefined, {
        year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC',
      }).format(d);
    } catch (_) {
      return isoDate;
    }
  }

  Object.assign(NS, {
    isUsableRate,
    buildRateIndex,
    supportedCurrencies,
    convert,
    formatMoney,
    formatDate,
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = NS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
