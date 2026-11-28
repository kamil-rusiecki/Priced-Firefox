/*
 * Priced — content script: when the selection is a price, show a small
 * bubble with the converted amount next to it.
 *
 * Everything the page could touch lives in a closed shadow root. The host
 * element carries its key styles inline with !important, because page CSS
 * beats :host rules. The <style> gets its text before it is inserted (Firefox
 * bug 1706787 with strict CSP); adoptedStyleSheets is avoided on purpose.
 */
(function () {
  'use strict';

  const CC = globalThis.Priced;
  if (!CC || !CC.parsePrice || CC.popupLoaded) return;
  CC.popupLoaded = true;
  if (!(document.documentElement instanceof HTMLElement)) return; // SVG/XML documents

  const t = (key, subs) => browser.i18n.getMessage(key, subs);
  const uiLocale = browser.i18n.getUILanguage();
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const settings = { autoPopup: true, siteOverrides: {} };
  browser.storage.local.get(['autoPopup', 'siteOverrides']).then((s) => {
    settings.autoPopup = s.autoPopup !== false;
    settings.siteOverrides = s.siteOverrides || {};
  }, () => {});

  let ui = null; // DOM of the bubble, built on first use
  let state = null; // { text, parsed, currency, rect, response }
  let requestSeq = 0;
  let currencyList = null;
  let suppressSelectionHide = false;

  // ---------------------------------------------------------------- helpers

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
      }
    }
    for (const c of children || []) node.appendChild(c);
    return node;
  }

  function svgIcon(paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', 'currentColor');
      p.setAttribute('stroke-width', '1.5');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
    }
    return svg;
  }
  const COPY_ICON = ['M5.5 5.5h7v8h-7z', 'M3.5 10.5v-8h6'];
  const DONE_ICON = ['M3 8.5l3 3 7-7'];

  function context() {
    const host = location.hostname;
    return {
      hostname: host,
      pageLang: document.documentElement.lang || '',
      overrides: settings.siteOverrides[host] || {},
    };
  }

  function inEditable(sel) {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return true;
    let node = sel.anchorNode;
    if (node && node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    return !!(node && node.isContentEditable);
  }

  /** → { sel, text } | { editable: true } | null */
  function currentSelection() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    if (inEditable(sel)) return { editable: true };
    const text = sel.toString();
    if (!text || text.length > 200 || !text.trim()) return null;
    return { sel, text };
  }

  function selectionRect(sel) {
    const range = sel.getRangeAt(0);
    let r = range.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) {
      const rects = range.getClientRects();
      if (!rects.length) return null;
      r = rects[0];
    }
    return {
      top: r.top + window.scrollY,
      bottom: r.bottom + window.scrollY,
      left: r.left + window.scrollX,
      right: r.right + window.scrollX,
    };
  }

  const isShown = () => !!(ui && ui.host.isConnected && ui.visible);
  const fromUi = (e) => !!(ui && e.composedPath().includes(ui.host));

  function formatSource(amount, currency) {
    return CC.formatMoney ? CC.formatMoney(amount, currency, uiLocale, 'code') : `${amount} ${currency}`;
  }

  // ---------------------------------------------------------------- UI

  const HOST_STYLE = [
    'all: initial', 'position: absolute', 'z-index: 2147483647', 'display: none',
    'margin: 0', 'padding: 0', 'border: 0', 'width: auto', 'height: auto',
    'min-width: 0', 'max-width: none', 'transform: none', 'opacity: 1',
    'pointer-events: auto', 'top: 0', 'left: 0',
  ].map((d) => `${d} !important`).join('; ');

  const CSS = `
    :host { color-scheme: light dark; }
    .box {
      --bg: #ffffff; --fg: #15141a; --muted: #5b5b66; --border: rgba(0,0,0,.12);
      --accent: #0b7a63; --hover: rgba(0,0,0,.06);
      --shadow: 0 8px 24px rgba(0,0,0,.16), 0 1px 3px rgba(0,0,0,.12);
      box-sizing: border-box; min-width: 160px; max-width: 360px;
      padding: 8px 8px 7px 12px; border: 1px solid var(--border); border-radius: 10px;
      background: var(--bg); color: var(--fg); box-shadow: var(--shadow);
      font: 13px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif;
      text-align: left; user-select: none; -moz-user-select: none; cursor: default;
    }
    @media (prefers-color-scheme: dark) {
      .box {
        --bg: #2b2a33; --fg: #fbfbfe; --muted: #c0c0ca; --border: rgba(255,255,255,.16);
        --accent: #5bd6b4; --hover: rgba(255,255,255,.09);
        --shadow: 0 8px 24px rgba(0,0,0,.5), 0 1px 3px rgba(0,0,0,.4);
      }
    }
    @media (prefers-reduced-motion: no-preference) {
      .box { animation: cc-in .12s ease-out; }
      @keyframes cc-in { from { opacity: 0; transform: translateY(3px); } }
    }
    .row { display: flex; align-items: center; gap: 8px; }
    .result {
      flex: 1; font-size: 18px; font-weight: 650; white-space: nowrap;
      font-variant-numeric: tabular-nums; letter-spacing: -.01em;
    }
    .result.error { font-size: 13px; font-weight: 500; white-space: normal; }
    button {
      font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0;
      cursor: pointer; -moz-appearance: none; appearance: none;
    }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .copy {
      flex: none; width: 28px; height: 28px; border-radius: 6px;
      display: grid; place-items: center; color: var(--muted);
    }
    .copy:hover { background: var(--hover); color: var(--fg); }
    .copy svg { width: 16px; height: 16px; display: block; }
    .copy.done { color: var(--accent); }
    .meta {
      display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px;
      margin-top: 2px; color: var(--muted); font-size: 12px;
    }
    .source {
      margin-left: -4px; padding: 1px 4px; border-radius: 5px; color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .source:hover, .source[aria-expanded="true"] { background: var(--hover); color: var(--fg); }
    .source::after {
      content: ""; display: inline-block; width: 5px; height: 5px; margin: 0 1px 0 6px;
      border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor;
      transform: translateY(-2px) rotate(45deg);
    }
    .dot::before { content: "\\00B7"; margin-right: 6px; }
    .picker {
      margin: 6px -4px 0 -8px; padding-top: 4px; border-top: 1px solid var(--border);
      max-height: 220px; overflow-y: auto; overscroll-behavior: contain;
    }
    .heading {
      margin: 6px 6px 2px; color: var(--muted); font-size: 11px; font-weight: 600;
      text-transform: uppercase; letter-spacing: .04em;
    }
    .option {
      display: flex; gap: 8px; width: 100%; padding: 4px 6px; border-radius: 5px;
      text-align: left; white-space: nowrap;
    }
    .option:hover { background: var(--hover); }
    .option .code { flex: none; width: 3.1em; font-weight: 600; }
    .option .name { overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
    .option[aria-current="true"] .code { color: var(--accent); }
    [hidden] { display: none !important; }
  `;

  function buildUi() {
    const host = document.createElement('priced-popup');
    host.setAttribute('style', HOST_STYLE);
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = CSS; // before insertion: see the header comment
    shadow.appendChild(style);

    const result = el('div', { class: 'result' });
    const copy = el('button', { class: 'copy', type: 'button', title: t('popupCopy'), 'aria-label': t('popupCopy') });
    copy.appendChild(svgIcon(COPY_ICON));
    const source = el('button', {
      class: 'source', type: 'button', title: t('popupChangeCurrency'), 'aria-expanded': 'false',
    });
    const rate = el('span', { class: 'dot' });
    const picker = el('div', { class: 'picker', hidden: '' });
    const box = el('div', { class: 'box', role: 'status', 'aria-label': t('popupLabel') }, [
      el('div', { class: 'row' }, [result, copy]),
      el('div', { class: 'meta' }, [source, rate]),
      picker,
    ]);
    shadow.appendChild(box);

    // Keep the page selection: a mousedown inside the bubble must not
    // collapse it (which would close the bubble before the click lands).
    shadow.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    // Clicks in the bubble are not the page's business (e.g. "click outside
    // closes my dialog" handlers).
    for (const type of ['mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup']) {
      shadow.addEventListener(type, (e) => e.stopPropagation());
    }
    copy.addEventListener('click', onCopy);
    source.addEventListener('click', togglePicker);

    return { host, shadow, box, result, copy, source, rate, picker, visible: false };
  }

  function ensureUi() {
    if (!ui) ui = buildUi();
    if (!ui.host.isConnected) document.documentElement.appendChild(ui.host);
    return ui;
  }

  function setHostStyle(prop, value) {
    ui.host.style.setProperty(prop, value, 'important');
  }

  function hide() {
    requestSeq++;
    state = null;
    if (!ui) return;
    ui.visible = false;
    setHostStyle('display', 'none');
    closePicker();
  }

  function render() {
    const s = state;
    const res = s.response;
    ensureUi();

    if (res.ok) {
      ui.result.textContent = `≈ ${res.formatted}`;
      ui.result.classList.remove('error');
      ui.copy.hidden = false;
      ui.source.textContent = res.source;
      const flags = [];
      if (res.weekly) flags.push(t('popupWeekly'));
      if (res.stale) flags.push(t('popupStale'));
      const rateText = t('rateSource', [res.rateDateFormatted]);
      ui.rate.textContent = flags.length ? `${rateText} (${flags.join(', ')})` : rateText;
      ui.rate.hidden = false;
    } else {
      ui.result.textContent = t('popupNoRates');
      ui.result.classList.add('error');
      ui.copy.hidden = true;
      ui.source.textContent = formatSource(s.parsed.amount, s.currency);
      ui.rate.hidden = true;
    }
    resetCopyButton();
    ui.visible = true;
    position();
  }

  function position() {
    if (!state || !ui) return;
    const r = state.rect;
    setHostStyle('visibility', 'hidden');
    setHostStyle('display', 'block');
    setHostStyle('top', '0px');
    setHostStyle('left', '0px');
    const box = ui.box.getBoundingClientRect();
    const docEl = document.documentElement;
    const viewW = docEl.clientWidth || window.innerWidth;
    const viewTop = window.scrollY;
    const viewLeft = window.scrollX;
    const gap = 8;

    let top = r.top - box.height - gap;
    if (top < viewTop + 4) top = r.bottom + gap;
    let left = (r.left + r.right) / 2 - box.width / 2;
    left = Math.max(viewLeft + 4, Math.min(left, viewLeft + viewW - box.width - 4));

    setHostStyle('top', `${Math.round(top)}px`);
    setHostStyle('left', `${Math.round(left)}px`);
    setHostStyle('visibility', 'visible');
  }

  // ---------------------------------------------------------------- copy

  function resetCopyButton() {
    clearTimeout(ui.copyTimer);
    ui.copy.classList.remove('done');
    ui.copy.replaceChildren(svgIcon(COPY_ICON));
    ui.copy.title = t('popupCopy');
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('style', 'position:fixed;top:0;left:0;opacity:0;');
    ui.shadow.appendChild(area);
    suppressSelectionHide = true;
    let ok = false;
    try {
      area.select();
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    area.remove();
    setTimeout(() => { suppressSelectionHide = false; }, 0);
    return ok;
  }

  async function onCopy() {
    if (!state || !state.response || !state.response.ok) return;
    const text = state.response.formatted;
    let ok = false;
    try {
      const res = await browser.runtime.sendMessage({ type: 'copy', text });
      ok = !!(res && res.ok);
    } catch (_) {
      ok = false;
    }
    if (!ok) ok = fallbackCopy(text);
    if (!ok || !ui) return;
    ui.copy.classList.add('done');
    ui.copy.replaceChildren(svgIcon(DONE_ICON));
    ui.copy.title = t('popupCopied');
    clearTimeout(ui.copyTimer);
    ui.copyTimer = setTimeout(() => ui && resetCopyButton(), 1200);
  }

  // ---------------------------------------------------------------- picker

  let currencyNames = null;
  function currencyName(code) {
    try {
      if (!currencyNames) currencyNames = new Intl.DisplayNames([uiLocale], { type: 'currency' });
      const name = currencyNames.of(code);
      return name && name !== code ? name : '';
    } catch (_) {
      return '';
    }
  }

  function closePicker() {
    if (!ui) return;
    ui.picker.hidden = true;
    ui.picker.replaceChildren();
    ui.source.setAttribute('aria-expanded', 'false');
  }

  async function togglePicker() {
    if (!state) return;
    if (!ui.picker.hidden) {
      closePicker();
      position();
      return;
    }
    const s = state;
    if (!currencyList) {
      try {
        const res = await browser.runtime.sendMessage({ type: 'listCurrencies' });
        currencyList = res && Array.isArray(res.codes) ? res.codes : null;
      } catch (_) {
        currencyList = null;
      }
    }
    if (s !== state) return;
    const all = currencyList || CC.CODES.slice().sort();
    const target = s.response && s.response.to;
    const option = (code) => {
      const b = el('button', { class: 'option', type: 'button', 'aria-current': String(code === s.currency) }, [
        el('span', { class: 'code', text: code }),
        el('span', { class: 'name', text: currencyName(code) }),
      ]);
      b.addEventListener('click', () => pickCurrency(code));
      return b;
    };

    const nodes = [];
    const likely = s.parsed.ambiguous ? s.parsed.candidates.filter((c) => c !== target && all.includes(c)) : [];
    if (likely.length) {
      nodes.push(el('div', { class: 'heading', text: t('popupSuggested') }));
      for (const c of likely) nodes.push(option(c));
      nodes.push(el('div', { class: 'heading', text: t('popupAllCurrencies') }));
    }
    for (const c of all) if (c !== target) nodes.push(option(c));

    ui.picker.replaceChildren(...nodes);
    ui.picker.hidden = false;
    ui.source.setAttribute('aria-expanded', 'true');
    position();
    const current = ui.picker.querySelector('[aria-current="true"]');
    if (current && !likely.length) current.scrollIntoView({ block: 'nearest' });
  }

  function pickCurrency(code) {
    const s = state;
    if (!s) return;
    s.currency = code;
    closePicker();
    if (s.parsed.ambiguous && s.parsed.symbol) {
      const host = location.hostname;
      const forHost = Object.assign({}, settings.siteOverrides[host], { [s.parsed.symbol]: code });
      settings.siteOverrides = Object.assign({}, settings.siteOverrides, { [host]: forHost });
      browser.storage.local.set({ siteOverrides: settings.siteOverrides }).catch(() => {});
    }
    convertAndShow(s);
  }

  // ---------------------------------------------------------------- flow

  async function convertAndShow(s) {
    const mine = ++requestSeq;
    let res;
    try {
      res = await browser.runtime.sendMessage({ type: 'convert', amount: s.parsed.amount, from: s.currency });
    } catch (_) {
      res = { error: 'no-rates' };
    }
    if (mine !== requestSeq || s !== state) return;
    if (!res || res.same || res.unsupported) {
      hide();
      return;
    }
    s.response = res;
    render();
  }

  function evaluateSelection() {
    const cur = currentSelection();
    if (!cur || cur.editable) {
      hide();
      return;
    }
    if (isShown() && state && state.text === cur.text) return;
    const parsed = CC.parsePrice(cur.text, context());
    if (!parsed || !settings.autoPopup) {
      hide();
      return;
    }
    const rect = selectionRect(cur.sel);
    if (!rect) return;
    hide();
    state = { text: cur.text, parsed, currency: parsed.currency, rect, response: null };
    convertAndShow(state);
  }

  // ---------------------------------------------------------------- events

  document.addEventListener('mouseup', (e) => {
    if (e.button !== 0 || fromUi(e)) return;
    setTimeout(evaluateSelection, 0);
  }, true);

  document.addEventListener('dblclick', (e) => {
    if (fromUi(e)) return;
    setTimeout(evaluateSelection, 0);
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || fromUi(e)) return;
    if (isShown()) hide();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isShown()) return;
    if (!ui.picker.hidden) {
      closePicker();
      position();
    } else {
      hide();
    }
  }, true);

  document.addEventListener('selectionchange', () => {
    if (!isShown() || suppressSelectionHide) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) hide();
  });

  window.addEventListener('resize', () => {
    if (isShown()) hide();
  });

  // Window scrolling moves the bubble with the page (absolute position);
  // scrolling an inner container would leave it behind, so close it.
  document.addEventListener('scroll', (e) => {
    if (!isShown() || fromUi(e)) return;
    if (e.target !== document && e.target !== document.documentElement) hide();
  }, { capture: true, passive: true });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.autoPopup) {
      settings.autoPopup = changes.autoPopup.newValue !== false;
      if (!settings.autoPopup) hide();
    }
    if (changes.siteOverrides) settings.siteOverrides = changes.siteOverrides.newValue || {};
    if (changes.targetCurrency && state && isShown()) convertAndShow(state);
  });

  // The context menu asks the frame where the selection is, so the menu and
  // the bubble agree (this frame knows <html lang> and the picked currency).
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'getSelectionResult') return undefined;
    const cur = currentSelection();
    if (!cur || cur.editable) return Promise.resolve({ handled: false });
    const parsed = CC.parsePrice(cur.text, context());
    if (!parsed) return Promise.resolve({ handled: true, price: null });
    const currency = state && state.text === cur.text ? state.currency : parsed.currency;
    return Promise.resolve({ handled: true, price: { amount: parsed.amount, currency } });
  });
})();
