'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const CC = require('../src/shared/parser.js');

const parse = (text, ctx = {}) => CC.parsePrice(text, { hostname: 'example.com', pageLang: '', overrides: {}, ...ctx });

function expectPrice(text, amount, currency, ctx) {
  const r = parse(text, ctx);
  assert.ok(r, `expected a price in ${JSON.stringify(text)}`);
  assert.equal(r.currency, currency, `currency for ${JSON.stringify(text)}`);
  assert.ok(Math.abs(r.amount - amount) < 1e-9, `amount for ${JSON.stringify(text)}: got ${r.amount}, want ${amount}`);
  return r;
}

function expectNone(text, ctx) {
  const r = parse(text, ctx);
  assert.equal(r, null, `expected no price in ${JSON.stringify(text)}, got ${JSON.stringify(r)}`);
}

test('formats listed in the design', () => {
  expectPrice('$49.99', 49.99, 'USD');
  expectPrice('49,99 €', 49.99, 'EUR');
  expectPrice('1 234,56 zł', 1234.56, 'PLN');
  expectPrice('USD 1,234.50', 1234.5, 'USD');
  expectPrice("CHF 1'299.–", 1299, 'CHF');
  expectPrice('¥12,800', 12800, 'JPY');
  expectPrice('£5', 5, 'GBP');
  expectPrice('1.299,00 EUR', 1299, 'EUR');
  expectPrice('R$ 59,90', 59.9, 'BRL');
  expectPrice('C$20', 20, 'CAD');
  expectPrice('100 dolarów', 100, 'USD');
  expectPrice('100 euro', 100, 'EUR');
});

test('non-breaking and thin spaces as thousands separators', () => {
  expectPrice('1 234,56 zł', 1234.56, 'PLN');
  expectPrice('12 999 Kč', 12999, 'CZK');
  expectPrice('1 000 Ft', 1000, 'HUF');
});

test('decimal and thousands separator rules', () => {
  expectPrice('$1,234', 1234, 'USD');
  expectPrice('1.234 €', 1234, 'EUR');
  expectPrice('1,5 €', 1.5, 'EUR');
  expectPrice('€0.99', 0.99, 'EUR');
  expectPrice('$1,234,567.89', 1234567.89, 'USD');
  expectPrice('1.234.567,89 €', 1234567.89, 'EUR');
  expectPrice('49,- zł', 49, 'PLN');
  expectPrice('19.- CHF', 19, 'CHF');
  expectPrice('1234.56 USD', 1234.56, 'USD');
  expectPrice('€ 1 299', 1299, 'EUR');
  expectPrice('₹1,23,456', 123456, 'INR');
  expectPrice('Rs. 12,34,567.50', 1234567.5, 'INR');
});

test('multipliers', () => {
  expectPrice('$5k', 5000, 'USD');
  expectPrice('$1.5M', 1500000, 'USD');
  expectPrice('5 tys. zł', 5000, 'PLN');
  expectPrice('2 mln zł', 2000000, 'PLN');
  expectPrice('3 mld USD', 3e9, 'USD');
});

test('price inside a short phrase', () => {
  expectPrice('Cena: $49.99 brutto', 49.99, 'USD');
  expectPrice('Now only 19,99 € per month', 19.99, 'EUR');
  expectPrice('od 299 zł', 299, 'PLN');
  const r = expectPrice('Was $59.99, now $39.99', 59.99, 'USD');
  assert.equal(r.matched, '$59.99');
});

test('symbols and codes on both sides', () => {
  expectPrice('20 $', 20, 'USD');
  expectPrice('€20', 20, 'EUR');
  expectPrice('20€', 20, 'EUR');
  expectPrice('EUR 20', 20, 'EUR');
  expectPrice('20 EUR', 20, 'EUR');
  expectPrice('20EUR', 20, 'EUR');
  expectPrice('zł 20', 20, 'PLN');
  expectPrice('kr 199', 199, 'SEK');
  expectPrice('199 kr.', 199, 'SEK');
  expectPrice('₹ 1,499', 1499, 'INR');
  expectPrice('₴250', 250, 'UAH');
  expectPrice('250 ₺', 250, 'TRY');
  expectPrice('250 TL', 250, 'TRY');
  expectPrice('Rp 50.000', 50000, 'IDR');
  expectPrice('RM 12.90', 12.9, 'MYR');
  expectPrice('100 lei', 100, 'RON');
  expectPrice('5 Fr.', 5, 'CHF');
  expectPrice('SFr. 5', 5, 'CHF');
  expectPrice('US$ 10', 10, 'USD');
  expectPrice('A$15', 15, 'AUD');
  expectPrice('NZ$15', 15, 'NZD');
  expectPrice('HK$100', 100, 'HKD');
  expectPrice('S$100', 100, 'SGD');
  expectPrice('NT$300', 300, 'TWD');
  expectPrice('MX$300', 300, 'MXN');
  expectPrice('S/ 45.50', 45.5, 'PEN');
  expectPrice('5 ZŁ', 5, 'PLN');
});

test('currency words in Polish and English', () => {
  expectPrice('100 dolarów kanadyjskich', 100, 'CAD');
  expectPrice('50 dollars', 50, 'USD');
  expectPrice('20 funtów', 20, 'GBP');
  expectPrice('20 pounds', 20, 'GBP');
  expectPrice('1000 złotych', 1000, 'PLN');
  expectPrice('500 koron czeskich', 500, 'CZK');
  expectPrice('500 koron szwedzkich', 500, 'SEK');
  expectPrice('3000 jenów', 3000, 'JPY');
  expectPrice('3000 yen', 3000, 'JPY');
  expectPrice('200 hrywien', 200, 'UAH');
  expectPrice('15 franków', 15, 'CHF');
});

test('ambiguous signs: fallback, domain, page language, site choice', () => {
  const r = expectPrice('$20', 20, 'USD');
  assert.equal(r.ambiguous, true);
  assert.equal(r.symbol, '$');
  assert.ok(r.candidates.includes('CAD'));
  assert.equal(r.candidates[0], 'USD');

  expectPrice('$20', 20, 'CAD', { hostname: 'www.amazon.ca' });
  expectPrice('$20', 20, 'AUD', { hostname: 'shop.example.com.au' });
  expectPrice('$20', 20, 'CAD', { pageLang: 'en-CA' });
  expectPrice('$20', 20, 'MXN', { pageLang: 'es-MX' });
  expectPrice('$20', 20, 'USD', { pageLang: 'pl' });
  expectPrice('$20', 20, 'USD', { hostname: 'sklep.pl', pageLang: 'pl-PL' });
  expectPrice('$20', 20, 'NZD', { overrides: { $: 'NZD' } });
  expectPrice('$20', 20, 'NZD', { hostname: 'www.amazon.ca', overrides: { $: 'NZD' } });
  // .co is used worldwide as a generic domain: no hint from it.
  expectPrice('$20', 20, 'USD', { hostname: 'startup.co' });

  expectPrice('199 kr', 199, 'NOK', { hostname: 'www.komplett.no' });
  expectPrice('199 kr', 199, 'DKK', { pageLang: 'da' });
  expectPrice('199 kr', 199, 'ISK', { pageLang: 'is-IS' });
  expectPrice('¥100', 100, 'CNY', { hostname: 'www.jd.cn' });
  expectPrice('¥100', 100, 'CNY', { pageLang: 'zh-CN' });
  expectPrice('Rs. 500', 500, 'PKR', { hostname: 'daraz.pk' });
  expectPrice('500 koron', 500, 'CZK');
  expectPrice('500 koron', 500, 'SEK', { hostname: 'example.se' });
  expectPrice('100 dolarów', 100, 'CAD', { pageLang: 'en-CA' });

  const fixed = expectPrice('€20', 20, 'EUR');
  assert.equal(fixed.ambiguous, false);
});

test('not prices', () => {
  expectNone('');
  expectNone('   ');
  expectNone('49.99');
  expectNone('v2.5');
  expectNone('100%');
  expectNone('12.05.2026');
  expectNone('+48 123 456 789');
  expectNone('USDA 5');
  expectNone('5 USDA');
  expectNone('TOP 10');
  expectNone('CVE 2024');
  expectNone('ALL 5');
  expectNone('Fr 12.05');
  expectNone('AMD 7950X');
  expectNone('5 USDT');
  expectNone('A5 EUR');
  expectNone('100 eurocentów');
  expectNone('5 won');
  expectNone('the $ sign');
  expectNone('price list');
  // Longer than 64 characters: an ordinary sentence, not a price selection.
  expectNone('W tym miesiącu rachunek za prąd wyniósł 249,99 zł, co jest dużo więcej niż zwykle bywało.');
});

test('suffix-only codes still work after the number', () => {
  expectPrice('500 ALL', 500, 'ALL');
  expectPrice('99 TRY', 99, 'TRY');
});

test('result shape', () => {
  const r = parse('Cena: 1 299,00 zł');
  assert.deepEqual(
    { amount: r.amount, currency: r.currency, ambiguous: r.ambiguous, matched: r.matched },
    { amount: 1299, currency: 'PLN', ambiguous: false, matched: '1 299,00 zł' }
  );
  assert.deepEqual(r.candidates, ['PLN']);
});

test('rejects absurd amounts', () => {
  expectNone('$0');
  expectNone('$1234567890123456789');
});
