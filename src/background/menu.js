/*
 * Priced — context menu entry "≈ 203,77 zł (50,00 USD)".
 *
 * Firefox keeps the menu items of an event page and recreates them itself on
 * every browser start, so the item is created only on install and when the
 * setting changes (removeAll() first, so `create` never hits an existing id).
 *
 * The item must be hidden whenever a menu opens. onShown inserts it with a
 * single refresh() and hides it again straight away with update() alone:
 * update() does not touch the open menu, so the user still sees and can click
 * the entry, but the next menu starts without it. Rebuilding an entry that is
 * already shown in an open native macOS menu leaves the old copy next to the
 * new one (two identical lines, only one with the icon).
 */
(function () {
  'use strict';

  const CC = globalThis.Priced;
  const MENU_ID = 'priced-convert';
  const msg = (key, subs) => browser.i18n.getMessage(key, subs);

  let lastInstance = 0;
  let nextInstance = 1;
  let lastResult = null;

  // On install the defaults written to storage trigger storage.onChanged
  // while onInstalled is still setting the menu up: run setups one by one.
  let setupQueue = Promise.resolve();
  function setupMenu(enabled) {
    setupQueue = setupQueue.catch(() => {}).then(async () => {
      await browser.menus.removeAll();
      if (!enabled) return;
      await new Promise((resolve) => {
        browser.menus.create({
          id: MENU_ID,
          title: msg('menuPlaceholder'),
          contexts: ['selection'],
          visible: false,
        }, resolve);
      });
    });
    return setupQueue;
  }
  CC.setupMenu = setupMenu;

  function hideItem() {
    return browser.menus.update(MENU_ID, { visible: false }).catch(() => {});
  }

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

  // Menu titles treat "&" as an access-key marker.
  const menuText = (str) => str.replace(/&/g, '&&');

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
      if (instance !== lastInstance || !price) return;

      // Wait for the result (downloading rates if needed) so the open menu is
      // rebuilt only once: a "loading…" entry replaced later would duplicate.
      const res = await CC.conversion(price.amount, price.currency);
      if (instance !== lastInstance) return;

      let props;
      if (res.ok) {
        lastResult = res;
        props = { enabled: true, title: menuText(msg('menuTitle', [res.formatted, res.source])) };
      } else if (res.error) {
        props = { enabled: false, title: msg('menuNoRates') };
      } else {
        return;
      }

      await browser.menus.update(MENU_ID, Object.assign({ visible: true }, props));
      if (instance === lastInstance) await browser.menus.refresh();
      await hideItem();
    } catch (_) {
      // The menu item may have been removed meanwhile (setting switched off).
    }
  });

  browser.menus.onHidden.addListener(() => {
    lastInstance = 0;
    hideItem();
  });

  browser.menus.onClicked.addListener((info) => {
    if (info.menuItemId !== MENU_ID || !lastResult) return;
    CC.copyText(lastResult.formatted);
  });
})();
