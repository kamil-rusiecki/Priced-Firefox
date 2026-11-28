/*
 * Priced — price recognition. Pure functions, no browser APIs.
 * parsePrice(text, ctx) → { amount, currency, candidates, ambiguous, symbol,
 *                           matched, index } | null
 * ctx = { hostname, pageLang, overrides }  (overrides: { [group]: code } for
 * the current site, e.g. { "$": "CAD" })
 */
(function (root) {
  'use strict';

  if (typeof module !== 'undefined' && module.exports && !(root.Priced && root.Priced.CODES)) {
    require('./currencies.js');
  }
  const NS = root.Priced;

  const MAX_LENGTH = 64;
  const MAX_DIGITS = 15;

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // marker text → { code | group }
  const prefixMarkers = new Map();
  const suffixMarkers = new Map();

  function addMarker(text, info, pos) {
    if (pos !== 'suffix' && !prefixMarkers.has(text)) prefixMarkers.set(text, info);
    if (pos !== 'prefix' && !suffixMarkers.has(text)) suffixMarkers.set(text, info);
  }

  for (const code of NS.CODES) {
    addMarker(code, { code }, NS.SUFFIX_ONLY_CODES.has(code) ? 'suffix' : 'both');
  }
  for (const [text, info] of NS.SYMBOLS) {
    addMarker(text, info, info.pos || 'both');
  }
  for (const [words, info] of NS.WORDS) {
    for (const w of words) {
      for (const variant of new Set([w, capitalize(w), w.toUpperCase()])) {
        addMarker(variant, info, 'suffix');
      }
    }
  }

  const alternation = (map) =>
    [...map.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join('|');

  // A number with optional grouping ("1 234", "1.234.567", "1'299", Indian
  // "1,23,456") and an
  // optional decimal part whose separator differs from the grouping one.
  // ",–" / ".-" after the number means "no cents" (49,- zł).
  const NUM =
    String.raw`(?<num>(?<ind>\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?)|\d{1,3}(?<g>[ '’.,])\d{3}(?:\k<g>\d{3})*(?:(?!\k<g>)[.,]\d+)?|\d+(?:[.,]\d+)?)` +
    String.raw`(?:[.,][-–—]{1,2})?`;
  const MULT = String.raw`(?:(?<m1>[kKM])|\s?(?<m2>tys\.?|mln|mld|bn))?`;
  const NOT_WORD_AFTER = String.raw`(?![\p{L}\p{N}])`;

  const PREFIX_RE = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?<marker>${alternation(prefixMarkers)})\s?${NUM}${MULT}${NOT_WORD_AFTER}`,
    'u'
  );
  const SUFFIX_RE = new RegExp(
    String.raw`(?<![\p{L}\p{N}.,'’])${NUM}${MULT}\s?(?<marker>${alternation(suffixMarkers)})${NOT_WORD_AFTER}`,
    'u'
  );

  const MULTIPLIERS = { k: 1e3, K: 1e3, M: 1e6, tys: 1e3, 'tys.': 1e3, mln: 1e6, mld: 1e9, bn: 1e9 };

  function normalize(text) {
    return String(text)
      .replace(/[     ]/g, ' ')
      .replace(/[​‎‏⁠]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toAmount(groups) {
    const raw = groups.num;
    if (raw.replace(/\D/g, '').length > MAX_DIGITS) return NaN;
    let s = raw;
    if (groups.ind) s = s.split(',').join('');
    else if (groups.g) s = s.split(groups.g).join('');
    s = s.replace(',', '.');
    let value = parseFloat(s);
    const mult = groups.m1 || groups.m2;
    if (mult) value *= MULTIPLIERS[mult];
    return value;
  }

  function resolve(info, ctx) {
    if (info.code) {
      return { currency: info.code, candidates: [info.code], ambiguous: false, symbol: null };
    }
    const group = NS.AMBIGUOUS[info.group];
    const candidates = group.candidates;
    const overrides = (ctx && ctx.overrides) || {};
    let currency = null;

    const chosen = overrides[info.group];
    if (chosen && NS.CODE_SET.has(chosen)) currency = chosen;

    if (!currency) {
      const byHost = NS.currencyForHostname(ctx && ctx.hostname);
      if (byHost && candidates.includes(byHost)) currency = byHost;
    }
    if (!currency) {
      const byLang = NS.currencyForLocale(ctx && ctx.pageLang);
      if (byLang && candidates.includes(byLang)) currency = byLang;
    }
    if (!currency) currency = group.fallback;

    const ordered = [currency, ...candidates.filter((c) => c !== currency)];
    return { currency, candidates: ordered, ambiguous: true, symbol: info.group };
  }

  function parsePrice(text, ctx) {
    if (text == null) return null;
    const s = normalize(text);
    if (!s || s.length > MAX_LENGTH) return null;

    const p = PREFIX_RE.exec(s);
    const q = SUFFIX_RE.exec(s);
    let m = p;
    let markers = prefixMarkers;
    if (!m || (q && q.index < m.index)) {
      m = q;
      markers = suffixMarkers;
    }
    if (!m) return null;

    const amount = toAmount(m.groups);
    if (!Number.isFinite(amount) || amount <= 0) return null;

    const info = markers.get(m.groups.marker);
    const resolved = resolve(info, ctx);
    return {
      amount,
      currency: resolved.currency,
      candidates: resolved.candidates,
      ambiguous: resolved.ambiguous,
      symbol: resolved.symbol,
      matched: m[0],
      index: m.index,
    };
  }

  Object.assign(NS, { parsePrice, normalizeText: normalize, MAX_SELECTION_LENGTH: MAX_LENGTH });

  if (typeof module !== 'undefined' && module.exports) module.exports = NS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
