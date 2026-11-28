/*
 * Priced — background event page: settings, conversions, clipboard.
 * All listeners are registered synchronously at the top level so Firefox can
 * wake the event page for them.
 */
(function () {
  'use strict';

  const CC = globalThis.Priced;
  const uiLocale = browser.i18n.getUILanguage();

  const ratesStore = CC.createRatesStore({
    storage: browser.storage.local,
    fetch: (url, init) => fetch(url, init),
  });
  CC.ratesStore = ratesStore;

  async function getSettings() {
    const s = await browser.storage.local.get(['targetCurrency', 'autoPopup', 'contextMenu', 'siteOverrides']);
    return {
      targetCurrency: s.targetCurrency || CC.defaultTargetCurrency(uiLocale),
      autoPopup: s.autoPopup !== false,
      contextMenu: s.contextMenu !== false,
      siteOverrides: s.siteOverrides || {},
    };
  }
  CC.getSettings = getSettings;

  /** Convert `amount` of `from` into the target currency, ready to display. */
  async function conversion(amount, from) {
    const { targetCurrency: to } = await getSettings();
    if (from === to) return { same: true };
    let rates;
    try {
      rates = await ratesStore.ensureRates();
    } catch (_) {
      return { error: 'no-rates' };
    }
    const index = CC.buildRateIndex(rates.cache);
    const r = CC.convert(amount, from, to, index);
    if (!r) return { unsupported: true };
    return {
      ok: true,
      amount,
      from,
      to,
      value: r.value,
      formatted: CC.formatMoney(r.value, to, uiLocale),
      source: CC.formatMoney(amount, from, uiLocale, 'code'),
      rateDate: r.rateDate,
      rateDateFormatted: CC.formatDate(r.rateDate, uiLocale),
      weekly: r.weekly,
      stale: rates.stale,
    };
  }
  CC.conversion = conversion;

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }
  CC.copyText = copyText;

  async function listCurrencies() {
    let cache = await ratesStore.getCached();
    if (!cache) {
      try {
        cache = (await ratesStore.ensureRates()).cache;
      } catch (_) {
        cache = null;
      }
    }
    if (!cache) return { codes: [...CC.CODES].sort() };
    return { codes: CC.supportedCurrencies(CC.buildRateIndex(cache)) };
  }

  async function ratesInfo() {
    const cache = await ratesStore.getCached();
    if (!cache) return { available: false };
    return {
      available: true,
      dateA: CC.formatDate(cache.A && cache.A.effectiveDate, uiLocale),
      dateB: CC.formatDate(cache.B && cache.B.effectiveDate, uiLocale),
      fetchedAt: cache.fetchedAt,
    };
  }

  async function refreshRates() {
    try {
      const { stale } = await ratesStore.ensureRates({ force: true });
      return Object.assign({ ok: !stale }, await ratesInfo());
    } catch (_) {
      return Object.assign({ ok: false }, await ratesInfo());
    }
  }

  function prefetch() {
    ratesStore.ensureRates().catch(() => {});
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return undefined;
    switch (msg.type) {
      case 'convert':
        if (typeof msg.amount !== 'number' || typeof msg.from !== 'string') return undefined;
        return conversion(msg.amount, msg.from.toUpperCase());
      case 'copy':
        if (typeof msg.text !== 'string') return undefined;
        return copyText(msg.text.slice(0, 200));
      case 'listCurrencies':
        return listCurrencies();
      case 'ratesInfo':
        return ratesInfo();
      case 'refreshRates':
        return refreshRates();
      default:
        return undefined;
    }
  });

  browser.runtime.onInstalled.addListener(async () => {
    const current = await browser.storage.local.get(['targetCurrency', 'autoPopup', 'contextMenu']);
    const defaults = {};
    if (!current.targetCurrency) defaults.targetCurrency = CC.defaultTargetCurrency(uiLocale);
    if (typeof current.autoPopup !== 'boolean') defaults.autoPopup = true;
    if (typeof current.contextMenu !== 'boolean') defaults.contextMenu = true;
    if (Object.keys(defaults).length) await browser.storage.local.set(defaults);
    const settings = await getSettings();
    await CC.setupMenu(settings.contextMenu);
    prefetch();
  });

  browser.runtime.onStartup.addListener(prefetch);

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.contextMenu) return;
    CC.setupMenu(changes.contextMenu.newValue !== false);
  });
})();
