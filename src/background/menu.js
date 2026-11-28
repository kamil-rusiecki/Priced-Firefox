/*
 * Priced — context menu entry "≈ 203,77 zł (50,00 USD)".
 *
 * Firefox keeps the menu items of an event page and recreates them itself on
 * every browser start, so the item is created only on install and when the
 * setting changes (removeAll() first, so `create` never hits an existing id).
 * The item stays hidden until onShown finds a price in the selection.
 */
(function () {
  'use strict';

  const CC = globalThis.Priced;
  const MENU_ID = 'priced-convert';
  const msg = (key, subs) => browser.i18n.getMessage(key, subs);

  let lastInstance = 0;
  let nextInstance = 1;
  let lastResult = null;

  async function setupMenu(enabled) {
    await browser.menus.removeAll();
    if (!enabled) return;
    browser.menus.create({
      id: MENU_ID,
      title: msg('menuPlaceholder'),
      contexts: ['selection'],
      visible: false,
    });
  }
  CC.setupMenu = setupMenu;

  function hostnameOf(url) {
    try {
      return new URL(url).hostname;
    } catch (_) {
      return '';
    }
  }

  // Ask the content script of the frame first: it knows <html lang> and gives
  // the same answer as the bubble. Fall back to parsing the selection here.
  async function findPrice(info, tab) {
    if (tab && typeof tab.id === 'number' && tab.id >= 0) {
      try {
        const r = await browser.tabs.sendMessage(
          tab.id,
          { type: 'getSelectionResult', text: info.selectionText || '' },
          { frameId: info.frameId || 0 }
        );
        if (r && r.handled) return r.price;
      } catch (_) {
        // No content script in this frame (e.g. a privileged page).
      }
    }
    if (!info.selectionText) return null;
    const hostname = hostnameOf(info.frameUrl || info.pageUrl);
    const { siteOverrides } = await browser.storage.local.get('siteOverrides');
    const p = CC.parsePrice(info.selectionText, {
      hostname,
      pageLang: '',
      overrides: (siteOverrides && siteOverrides[hostname]) || {},
    });
    return p ? { amount: p.amount, currency: p.currency } : null;
  }

  async function show(instance, props) {
    if (instance !== lastInstance) return;
    await browser.menus.update(MENU_ID, props);
    if (instance !== lastInstance) return;
    browser.menus.refresh();
  }

  // Menu titles treat "&" as an access-key marker.
  const menuText = (s) => s.replace(/&/g, '&&');

  browser.menus.onShown.addListener(async (info, tab) => {
    // menuIds lists only visible items, and ours starts hidden, so the
    // context decides instead.
    if (!info.contexts || !info.contexts.includes('selection')) return;
    const instance = nextInstance++;
    lastInstance = instance;
    lastResult = null;

    try {
      const { contextMenu } = await CC.getSettings();
      if (!contextMenu) return;

      const price = await findPrice(info, tab);
      if (instance !== lastInstance) return;
      if (!price) {
        await show(instance, { visible: false });
        return;
      }

      if (!(await CC.ratesStore.getCached())) {
        await show(instance, { visible: true, enabled: false, title: msg('menuLoading') });
      }
      const res = await CC.conversion(price.amount, price.currency);
      if (instance !== lastInstance) return;

      if (res.ok) {
        lastResult = res;
        await show(instance, {
          visible: true,
          enabled: true,
          title: menuText(msg('menuTitle', [res.formatted, res.source])),
        });
      } else if (res.error) {
        await show(instance, { visible: true, enabled: false, title: msg('menuNoRates') });
      } else {
        await show(instance, { visible: false });
      }
    } catch (_) {
      // The menu item may have been removed meanwhile (setting switched off).
    }
  });

  browser.menus.onHidden.addListener(() => {
    lastInstance = 0;
    browser.menus.update(MENU_ID, { visible: false }).catch(() => {});
  });

  browser.menus.onClicked.addListener((info) => {
    if (info.menuItemId !== MENU_ID || !lastResult) return;
    CC.copyText(lastResult.formatted);
  });
})();
