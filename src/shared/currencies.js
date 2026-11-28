/*
 * Priced — currency data shared by the content script, the background
 * script and the Node tests. Classic script: attaches to globalThis.Priced
 * and, under Node, also exports through module.exports.
 */
(function (root) {
  'use strict';

  const NS = (root.Priced = root.Priced || {});

  // ISO 4217 codes published by NBP (tables A and B) plus PLN itself.
  // XDR (IMF special drawing right) is deliberately absent: it is not a currency
  // anyone prices goods in.
  const CODES = [
    'PLN',
    // Table A
    'THB', 'USD', 'AUD', 'HKD', 'CAD', 'NZD', 'SGD', 'EUR', 'HUF', 'CHF', 'GBP',
    'UAH', 'JPY', 'CZK', 'DKK', 'ISK', 'NOK', 'SEK', 'RON', 'TRY', 'ILS', 'CLP',
    'PHP', 'MXN', 'ZAR', 'BRL', 'MYR', 'IDR', 'INR', 'KRW', 'CNY',
    // Table B
    'AFN', 'MGA', 'PAB', 'ETB', 'VES', 'BOB', 'CRC', 'SVC', 'NIO', 'GMD', 'MKD',
    'DZD', 'BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'RSD', 'TND', 'MAD', 'AED', 'STN',
    'BSD', 'BBD', 'BZD', 'BND', 'FJD', 'GYD', 'JMD', 'LRD', 'NAD', 'SRD', 'TTD',
    'XCD', 'SBD', 'VND', 'AMD', 'CVE', 'AWG', 'BIF', 'XOF', 'XAF', 'XPF', 'DJF',
    'GNF', 'KMF', 'CDF', 'RWF', 'EGP', 'GIP', 'LBP', 'SSP', 'SDG', 'SYP', 'GHS',
    'HTG', 'PYG', 'XCG', 'PGK', 'LAK', 'MWK', 'ZMW', 'AOA', 'MMK', 'GEL', 'MDL',
    'ALL', 'HNL', 'SLE', 'SZL', 'LSL', 'AZN', 'MZN', 'NGN', 'ERN', 'TWD', 'TMT',
    'MRU', 'TOP', 'MOP', 'ARS', 'DOP', 'COP', 'CUP', 'UYU', 'BWP', 'GTQ', 'IRR',
    'YER', 'QAR', 'OMR', 'SAR', 'KHR', 'BYN', 'RUB', 'LKR', 'MVR', 'MUR', 'NPR',
    'PKR', 'SCR', 'PEN', 'KGS', 'TJS', 'UZS', 'KES', 'SOS', 'TZS', 'UGX', 'BDT',
    'WST', 'KZT', 'MNT', 'VUV', 'BAM', 'ZWG',
  ];

  // Codes that are also ordinary words or common abbreviations ("TOP 10",
  // "CVE 2024", "ALL 5"). They count as a currency only after the number.
  const SUFFIX_ONLY_CODES = new Set([
    'ALL', 'TOP', 'CUP', 'SOS', 'MAD', 'PEN', 'BOB', 'GEL', 'BAM', 'LAK', 'MOP',
    'AMD', 'ERN', 'TRY', 'CVE', 'MDL', 'TMT', 'NAD', 'SAR', 'WST',
  ]);

  // Symbols and words that can mean more than one currency. The first
  // candidate is shown first in the picker; `fallback` is used when neither
  // the site's domain nor its language settles it.
  const AMBIGUOUS = {
    '$': {
      fallback: 'USD',
      candidates: ['USD', 'CAD', 'AUD', 'NZD', 'MXN', 'SGD', 'HKD', 'TWD', 'ARS', 'CLP', 'COP'],
    },
    kr: { fallback: 'SEK', candidates: ['SEK', 'NOK', 'DKK', 'ISK'] },
    '¥': { fallback: 'JPY', candidates: ['JPY', 'CNY'] },
    Rs: { fallback: 'INR', candidates: ['INR', 'PKR', 'LKR', 'NPR', 'MUR', 'SCR'] },
    korona: { fallback: 'CZK', candidates: ['CZK', 'SEK', 'NOK', 'DKK', 'ISK'] },
  };

  // Currency signs. `pos`: where the sign may stand relative to the number.
  // Each entry maps to a fixed `code` or to an ambiguity `group`.
  const SYMBOLS = [
    ['$', { group: '$' }],
    ['US$', { code: 'USD' }],
    ['C$', { code: 'CAD' }], ['CA$', { code: 'CAD' }], ['CAN$', { code: 'CAD' }],
    ['A$', { code: 'AUD' }], ['AU$', { code: 'AUD' }],
    ['NZ$', { code: 'NZD' }],
    ['HK$', { code: 'HKD' }],
    ['S$', { code: 'SGD' }], ['SG$', { code: 'SGD' }],
    ['R$', { code: 'BRL' }],
    ['MX$', { code: 'MXN' }], ['Mex$', { code: 'MXN' }],
    ['NT$', { code: 'TWD' }],
    ['€', { code: 'EUR' }],
    ['£', { code: 'GBP' }],
    ['¥', { group: '¥' }], ['￥', { group: '¥' }],
    ['円', { code: 'JPY' }],
    ['元', { code: 'CNY' }], ['RMB', { code: 'CNY' }],
    ['₹', { code: 'INR' }],
    ['₩', { code: 'KRW' }],
    ['₴', { code: 'UAH' }],
    ['₺', { code: 'TRY' }], ['TL', { code: 'TRY', pos: 'suffix' }],
    ['₪', { code: 'ILS' }], ['NIS', { code: 'ILS' }],
    ['₽', { code: 'RUB' }],
    ['฿', { code: 'THB' }],
    ['₱', { code: 'PHP' }],
    ['₫', { code: 'VND' }],
    ['₦', { code: 'NGN' }],
    ['₸', { code: 'KZT' }],
    ['₼', { code: 'AZN' }],
    ['₾', { code: 'GEL' }],
    ['₲', { code: 'PYG' }],
    ['₡', { code: 'CRC' }],
    ['zł', { code: 'PLN' }], ['Zł', { code: 'PLN' }], ['ZŁ', { code: 'PLN' }],
    ['zl', { code: 'PLN', pos: 'suffix' }],
    ['Kč', { code: 'CZK' }],
    ['Ft', { code: 'HUF', pos: 'suffix' }],
    ['kr.', { group: 'kr' }], ['kr', { group: 'kr' }],
    ['Kr.', { group: 'kr' }], ['Kr', { group: 'kr' }],
    ['SFr.', { code: 'CHF' }], ['sFr.', { code: 'CHF' }],
    // "Fr 12.05" is also a German date (Freitag), so only after the number.
    ['Fr.', { code: 'CHF', pos: 'suffix' }], ['Fr', { code: 'CHF', pos: 'suffix' }],
    ['lei', { code: 'RON', pos: 'suffix' }],
    ['Rp', { code: 'IDR' }],
    ['RM', { code: 'MYR' }],
    ['Rs.', { group: 'Rs' }], ['Rs', { group: 'Rs' }], ['₨', { group: 'Rs' }],
    ['S/.', { code: 'PEN' }], ['S/', { code: 'PEN' }],
  ];

  // Currency names (Polish and English). Words only count after the number
  // ("100 dolarów"). Longer phrases win over their first word.
  const WORDS = [
    // $-group: plain "dollar" is as ambiguous as "$".
    [['dolar', 'dolara', 'dolary', 'dolarów', 'dollar', 'dollars'], { group: '$' }],
    [['dolarów amerykańskich', 'dolary amerykańskie', 'dolar amerykański', 'US dollars', 'US dollar'], { code: 'USD' }],
    [['dolarów kanadyjskich', 'dolary kanadyjskie', 'dolar kanadyjski', 'Canadian dollars'], { code: 'CAD' }],
    [['dolarów australijskich', 'dolary australijskie', 'dolar australijski', 'Australian dollars'], { code: 'AUD' }],
    [['euro', 'euros'], { code: 'EUR' }],
    [['złotych', 'złote', 'złoty', 'złotego', 'zloty', 'zlotys', 'zlotych'], { code: 'PLN' }],
    [['funt', 'funta', 'funty', 'funtów', 'funtów szterlingów', 'pound', 'pounds'], { code: 'GBP' }],
    [['frank', 'franka', 'franki', 'franków', 'franków szwajcarskich', 'Swiss francs'], { code: 'CHF' }],
    [['jen', 'jenów', 'jeny', 'yen'], { code: 'JPY' }],
    [['juan', 'juanów', 'juany', 'yuan', 'renminbi'], { code: 'CNY' }],
    [['korona', 'korony', 'koron'], { group: 'korona' }],
    [['koron czeskich', 'korony czeskie', 'korona czeska', 'Czech korunas', 'Czech koruna'], { code: 'CZK' }],
    [['koron szwedzkich', 'korony szwedzkie', 'korona szwedzka', 'kronor'], { code: 'SEK' }],
    [['koron norweskich', 'korony norweskie', 'korona norweska'], { code: 'NOK' }],
    [['koron duńskich', 'korony duńskie', 'korona duńska'], { code: 'DKK' }],
    [['koron islandzkich', 'korony islandzkie'], { code: 'ISK' }],
    [['kroner', 'krone', 'krona'], { group: 'kr' }],
    [['hrywien', 'hrywny', 'hrywna', 'hryvnia', 'hryvnias'], { code: 'UAH' }],
    [['rubli', 'ruble', 'rubel', 'rubles', 'roubles'], { code: 'RUB' }],
    [['forint', 'forintów', 'forinty', 'forints'], { code: 'HUF' }],
    [['lej', 'lejów', 'leu'], { code: 'RON' }],
    [['rupii', 'rupee', 'rupees'], { group: 'Rs' }],
    [['lir tureckich', 'liry tureckie', 'lira turecka', 'Turkish lira'], { code: 'TRY' }],
    [['reali', 'reais'], { code: 'BRL' }],
    [['wonów'], { code: 'KRW' }],
    [['batów', 'baht'], { code: 'THB' }],
    [['szekli', 'szekle', 'shekels'], { code: 'ILS' }],
  ];

  // Region (ISO 3166) → currency. Used for page languages like "en-CA", for
  // the default target currency from the browser's UI language, and for
  // country-code domains.
  const REGION_CURRENCY = {
    PL: 'PLN', US: 'USD', GB: 'GBP', UK: 'GBP', CH: 'CHF', LI: 'CHF',
    CA: 'CAD', AU: 'AUD', NZ: 'NZD', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP',
    UY: 'UYU', BR: 'BRL', PE: 'PEN', SG: 'SGD', HK: 'HKD', TW: 'TWD', CN: 'CNY',
    JP: 'JPY', KR: 'KRW', IN: 'INR', PK: 'PKR', LK: 'LKR', NP: 'NPR', MU: 'MUR',
    SC: 'SCR', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', CZ: 'CZK', HU: 'HUF',
    RO: 'RON', UA: 'UAH', TR: 'TRY', IL: 'ILS', RU: 'RUB', BY: 'BYN', TH: 'THB',
    VN: 'VND', ID: 'IDR', MY: 'MYR', PH: 'PHP', ZA: 'ZAR', AE: 'AED', SA: 'SAR',
    EG: 'EGP', NG: 'NGN', KE: 'KES', KZ: 'KZT', GE: 'GEL', AM: 'AMD', AZ: 'AZN',
    RS: 'RSD', MK: 'MKD', AL: 'ALL', BA: 'BAM', MD: 'MDL',
    // Euro area (Bulgaria joined on 1 January 2026).
    AT: 'EUR', BE: 'EUR', BG: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR',
    FI: 'EUR', FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR',
    LU: 'EUR', LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR',
    AD: 'EUR', MC: 'EUR', SM: 'EUR', VA: 'EUR', ME: 'EUR', XK: 'EUR',
  };

  // Language (no region) → currency.
  const LANG_CURRENCY = {
    pl: 'PLN', en: 'USD', cs: 'CZK', hu: 'HUF', ro: 'RON', sv: 'SEK', nb: 'NOK',
    nn: 'NOK', no: 'NOK', da: 'DKK', is: 'ISK', ja: 'JPY', zh: 'CNY', ko: 'KRW',
    uk: 'UAH', tr: 'TRY', he: 'ILS', ru: 'RUB', be: 'BYN', th: 'THB', vi: 'VND',
    id: 'IDR', ms: 'MYR', hi: 'INR', ka: 'GEL', hy: 'AMD', kk: 'KZT', sr: 'RSD',
    mk: 'MKD', sq: 'ALL', bs: 'BAM',
    de: 'EUR', fr: 'EUR', es: 'EUR', it: 'EUR', nl: 'EUR', pt: 'EUR', fi: 'EUR',
    sk: 'EUR', sl: 'EUR', et: 'EUR', lv: 'EUR', lt: 'EUR', el: 'EUR', ga: 'EUR',
    mt: 'EUR', hr: 'EUR', bg: 'EUR', lb: 'EUR', ca: 'EUR', eu: 'EUR', gl: 'EUR',
  };

  // Country-code domains that are reliable hints for an ambiguous sign.
  // Generic-use ccTLDs (.co, .io, .tv, .me, …) are intentionally missing.
  const TLD_REGIONS = new Set([
    'ca', 'au', 'nz', 'mx', 'ar', 'cl', 'sg', 'hk', 'tw', 'cn', 'jp', 'in', 'pk',
    'lk', 'np', 'mu', 'sc', 'se', 'no', 'dk', 'is', 'cz', 'us', 'uy',
  ]);

  /** Currency for a BCP 47 tag such as "en-CA", "pl", "zh-Hant-TW". */
  function currencyForLocale(tag) {
    if (!tag || typeof tag !== 'string') return null;
    const parts = tag.trim().split(/[-_]/);
    const lang = parts[0].toLowerCase();
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      if (/^[A-Za-z]{2}$/.test(p)) {
        const region = REGION_CURRENCY[p.toUpperCase()];
        if (region) return region;
      }
    }
    return LANG_CURRENCY[lang] || null;
  }

  /** Currency hinted by the hostname's country-code domain, if any. */
  function currencyForHostname(hostname) {
    if (!hostname || typeof hostname !== 'string') return null;
    const tld = hostname.toLowerCase().replace(/\.$/, '').split('.').pop();
    if (!TLD_REGIONS.has(tld)) return null;
    return REGION_CURRENCY[tld.toUpperCase()] || null;
  }

  /** Default target currency for a browser UI language. */
  function defaultTargetCurrency(uiLanguage) {
    return currencyForLocale(uiLanguage) || 'USD';
  }

  Object.assign(NS, {
    CODES,
    CODE_SET: new Set(CODES),
    SUFFIX_ONLY_CODES,
    AMBIGUOUS,
    SYMBOLS,
    WORDS,
    REGION_CURRENCY,
    LANG_CURRENCY,
    currencyForLocale,
    currencyForHostname,
    defaultTargetCurrency,
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = NS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
