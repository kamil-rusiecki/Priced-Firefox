// Minimal stand-in for the WebExtension `browser` API, used only to render
// the options page over http in the e2e screenshot run. Not shipped.
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const lang = params.get('lang') || 'pl';
  const xhr = new XMLHttpRequest();
  xhr.open('GET', `/_locales/${lang}/messages.json`, false);
  xhr.send();
  const messages = JSON.parse(xhr.responseText);

  function getMessage(key, subs) {
    const entry = messages[key];
    if (!entry) return '';
    const list = subs == null ? [] : Array.isArray(subs) ? subs : [subs];
    return entry.message.replace(/\$([A-Za-z0-9_]+)\$/g, (_, name) => {
      const ph = entry.placeholders && entry.placeholders[name.toLowerCase()];
      if (!ph) return '';
      return ph.content.replace(/\$(\d)/g, (__, n) => list[Number(n) - 1] ?? '');
    });
  }

  const store = {
    targetCurrency: 'PLN',
    autoPopup: true,
    contextMenu: true,
    siteOverrides: { 'www.amazon.ca': { $: 'CAD' }, 'www.komplett.no': { kr: 'NOK' } },
  };
  const listeners = { storage: [] };
  const noopEvent = { addListener() {}, removeListener() {} };

  window.browser = {
    i18n: { getMessage, getUILanguage: () => lang },
    storage: {
      local: {
        async get(keys) {
          const ks = keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of ks) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: store[k], newValue: v };
            store[k] = v;
          }
          for (const l of listeners.storage) l(changes, 'local');
        },
      },
      onChanged: { addListener: (fn) => listeners.storage.push(fn), removeListener() {} },
    },
    runtime: {
      async sendMessage(msg) {
        if (msg.type === 'listCurrencies') return { codes: ['AUD', 'CAD', 'CHF', 'CZK', 'EUR', 'GBP', 'JPY', 'NOK', 'PLN', 'SEK', 'USD'] };
        if (msg.type === 'ratesInfo' || msg.type === 'refreshRates') {
          return { ok: true, available: true, dateA: '27.11.2026', dateB: '25.11.2026', fetchedAt: Date.UTC(2026, 10, 28, 13, 5) };
        }
        return null;
      },
    },
    permissions: {
      contains: async () => params.get('perm') !== 'off',
      request: async () => true,
      onAdded: noopEvent,
      onRemoved: noopEvent,
    },
  };
})();
