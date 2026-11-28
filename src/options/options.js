'use strict';

(function () {
  const CC = globalThis.Priced;
  const t = (key, subs) => browser.i18n.getMessage(key, subs);
  const uiLocale = browser.i18n.getUILanguage();
  const $ = (id) => document.getElementById(id);
  const ALL_SITES = { origins: ['<all_urls>'] };

  document.documentElement.lang = uiLocale;
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);

  let names = null;
  function currencyName(code) {
    try {
      if (!names) names = new Intl.DisplayNames([uiLocale], { type: 'currency' });
      const n = names.of(code);
      return n && n !== code ? n : '';
    } catch (_) {
      return '';
    }
  }

  async function loadTarget(current) {
    let codes;
    try {
      codes = (await browser.runtime.sendMessage({ type: 'listCurrencies' })).codes;
    } catch (_) {
      codes = CC.CODES.slice().sort();
    }
    if (!codes.includes(current)) codes = [...codes, current].sort();
    const select = $('target');
    select.replaceChildren(...codes.map((code) => {
      const name = currencyName(code);
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = name ? `${code} — ${name}` : code;
      return opt;
    }));
    select.value = current;
  }

  function renderOverrides(siteOverrides) {
    const list = $('overrides');
    const rows = [];
    for (const [site, map] of Object.entries(siteOverrides || {}).sort(([a], [b]) => a.localeCompare(b))) {
      for (const [symbol, code] of Object.entries(map || {})) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        const siteEl = document.createElement('span');
        siteEl.className = 'site';
        siteEl.textContent = site;
        label.append(siteEl, document.createTextNode(`: ${symbol} → ${code}`));
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = t('optRemove');
        btn.addEventListener('click', () => removeOverride(site, symbol));
        li.append(label, btn);
        rows.push(li);
      }
    }
    list.replaceChildren(...rows);
    $('overrides-empty').hidden = rows.length > 0;
  }

  async function removeOverride(site, symbol) {
    const { siteOverrides = {} } = await browser.storage.local.get('siteOverrides');
    const forSite = Object.assign({}, siteOverrides[site]);
    delete forSite[symbol];
    const next = Object.assign({}, siteOverrides);
    if (Object.keys(forSite).length) next[site] = forSite;
    else delete next[site];
    await browser.storage.local.set({ siteOverrides: next });
  }

  function renderRates(info) {
    if (!info || !info.available) {
      $('rates-info').textContent = t('optRatesNone');
      $('rates-checked').textContent = '';
      return;
    }
    $('rates-info').textContent = t('optRatesInfo', [info.dateA || '—', info.dateB || '—']);
    const when = new Intl.DateTimeFormat(uiLocale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(info.fetchedAt));
    $('rates-checked').textContent = t('optLastChecked', [when]);
  }

  async function checkPermission() {
    let granted = true;
    try {
      granted = await browser.permissions.contains(ALL_SITES);
    } catch (_) {
      granted = true;
    }
    $('perm').hidden = granted;
  }

  async function init() {
    const s = await browser.storage.local.get(['targetCurrency', 'autoPopup', 'contextMenu', 'siteOverrides']);
    await loadTarget(s.targetCurrency || CC.defaultTargetCurrency(uiLocale));
    $('autoPopup').checked = s.autoPopup !== false;
    $('contextMenu').checked = s.contextMenu !== false;
    renderOverrides(s.siteOverrides);
    renderRates(await browser.runtime.sendMessage({ type: 'ratesInfo' }).catch(() => null));
    checkPermission();
  }

  $('target').addEventListener('change', (e) => browser.storage.local.set({ targetCurrency: e.target.value }));
  $('autoPopup').addEventListener('change', (e) => browser.storage.local.set({ autoPopup: e.target.checked }));
  $('contextMenu').addEventListener('change', (e) => browser.storage.local.set({ contextMenu: e.target.checked }));

  $('refresh').addEventListener('click', async () => {
    const btn = $('refresh');
    btn.disabled = true;
    $('refresh-status').textContent = t('optRefreshing');
    const res = await browser.runtime.sendMessage({ type: 'refreshRates' }).catch(() => null);
    btn.disabled = false;
    $('refresh-status').textContent = res && res.ok ? t('optRefreshDone') : t('optRefreshFailed');
    renderRates(res);
  });

  // permissions.request must run straight from the click, before any await.
  $('perm-btn').addEventListener('click', () => {
    browser.permissions.request(ALL_SITES).then(checkPermission, checkPermission);
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.siteOverrides) renderOverrides(changes.siteOverrides.newValue);
  });
  browser.permissions.onAdded.addListener(checkPermission);
  browser.permissions.onRemoved.addListener(checkPermission);

  init();
})();
