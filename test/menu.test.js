'use strict';

// The context-menu entry, run against a fake `menus` API that records calls
// and behaves like Firefox where it matters:
//  - create() with an existing id fails,
//  - update() changes properties only; refresh() rebuilds the open menu.
// On macOS, rebuilding an item that is already shown in the open native menu
// leaves the old copy next to the new one, so the entry must be hidden
// whenever a menu opens and be inserted with exactly one refresh().

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MENU_SOURCE = fs.readFileSync(path.join(__dirname, '../src/background/menu.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

function setup(options = {}) {
  const calls = [];
  const items = new Map();
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  let conversionGate = null;

  const browser = {
    i18n: { getMessage: (key, subs) => (subs ? `${key}:${[].concat(subs).join('|')}` : key) },
    storage: { local: { get: async () => ({}) } },
    tabs: {
      sendMessage: async () => (options.price === null
        ? { handled: true, price: null }
        : { handled: true, price: { amount: 49.99, currency: 'USD' } }),
    },
    menus: {
      async removeAll() { calls.push(['removeAll']); items.clear(); },
      create(props, cb) {
        if (items.has(props.id)) {
          calls.push(['create-error', props.id]);
          const err = new Error(`ID already exists: ${props.id}`);
          if (cb) { cb(); return props.id; }
          throw err;
        }
        calls.push(['create', props.id, props.visible]);
        items.set(props.id, Object.assign({}, props));
        if (cb) cb();
        return props.id;
      },
      async update(id, props) {
        calls.push(['update', id, Object.assign({}, props)]);
        if (!items.has(id)) throw new Error(`Cannot find menu item with id ${id}`);
        Object.assign(items.get(id), props);
      },
      async refresh() { calls.push(['refresh']); },
      onShown: on('shown'),
      onHidden: on('hidden'),
      onClicked: on('clicked'),
    },
    runtime: { lastError: null },
  };

  const CC = {
    getSettings: async () => ({ contextMenu: true }),
    ratesStore: { getCached: async () => (options.cached === false ? null : { A: {} }) },
    conversion: async (amount, from) => {
      if (conversionGate) await conversionGate;
      if (options.conversion) return options.conversion;
      return { ok: true, formatted: '203,73 zł', source: `${amount} ${from}` };
    },
    copyText: async (text) => { calls.push(['copy', text]); return { ok: true }; },
    parsePrice: () => null,
  };

  const sandbox = { browser, Priced: CC, URL, console, setTimeout };
  vm.runInNewContext(MENU_SOURCE, sandbox);

  return {
    calls,
    items,
    CC,
    listeners,
    holdConversion() {
      let release;
      conversionGate = new Promise((r) => { release = r; });
      return () => { conversionGate = null; release(); };
    },
    async openMenu(selectionText = '$49.99') {
      listeners.shown({ contexts: ['selection', 'all'], selectionText, frameId: 0, menuIds: [] }, { id: 1 });
      await settle();
    },
    closeMenu() { listeners.hidden(); },
  };
}

const refreshes = (calls) => calls.filter((c) => c[0] === 'refresh').length;
const lastUpdate = (calls) => [...calls].reverse().find((c) => c[0] === 'update');

test('a price: one refresh, and the entry is hidden again right after it', async () => {
  const m = setup();
  await m.CC.setupMenu(true);
  m.calls.length = 0;

  await m.openMenu();

  assert.equal(refreshes(m.calls), 1);
  const iRefresh = m.calls.findIndex((c) => c[0] === 'refresh');
  const shown = m.calls.slice(0, iRefresh).find((c) => c[0] === 'update');
  assert.equal(shown[2].visible, true);
  assert.equal(shown[2].title, 'menuTitle:203,73 zł|49.99 USD');
  // Hidden again after the refresh, without another refresh: the open menu
  // keeps its element, the next menu starts without it.
  assert.equal(lastUpdate(m.calls)[2].visible, false);
  assert.ok(m.calls.findIndex((c) => c === lastUpdate(m.calls)) > iRefresh);
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('rates not cached yet: still exactly one refresh (no "loading" step)', async () => {
  const m = setup({ cached: false });
  await m.CC.setupMenu(true);
  m.calls.length = 0;

  await m.openMenu();

  assert.equal(refreshes(m.calls), 1);
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('not a price: the menu is left alone', async () => {
  const m = setup({ price: null });
  await m.CC.setupMenu(true);
  m.calls.length = 0;

  await m.openMenu('hello');

  assert.equal(refreshes(m.calls), 0);
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('menu closed while converting: no refresh, entry stays hidden', async () => {
  const m = setup();
  await m.CC.setupMenu(true);
  m.calls.length = 0;

  const release = m.holdConversion();
  m.listeners.shown({ contexts: ['selection'], selectionText: '$49.99', frameId: 0, menuIds: [] }, { id: 1 });
  await settle();
  m.closeMenu();
  release();
  await settle();

  assert.equal(refreshes(m.calls), 0);
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('reopening quickly never finds the entry visible when the menu opens', async () => {
  const m = setup();
  await m.CC.setupMenu(true);
  await m.openMenu();
  // No onHidden yet (it is asynchronous): the next menu opens right away.
  assert.equal(m.items.get('priced-convert').visible, false);
  await m.openMenu();
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('clicking copies the shown result even though the entry is already hidden', async () => {
  const m = setup();
  await m.CC.setupMenu(true);
  await m.openMenu();
  m.listeners.clicked({ menuItemId: 'priced-convert' });
  await settle();
  assert.deepEqual(m.calls.find((c) => c[0] === 'copy'), ['copy', '203,73 zł']);
});

test('concurrent setupMenu calls (install + settings change) create the entry once, without errors', async () => {
  const m = setup();
  await Promise.all([m.CC.setupMenu(true), m.CC.setupMenu(true)]);
  await settle();
  assert.equal(m.calls.filter((c) => c[0] === 'create-error').length, 0);
  assert.equal(m.items.size, 1);
  assert.equal(m.items.get('priced-convert').visible, false);
});

test('switching the setting off removes the entry', async () => {
  const m = setup();
  await m.CC.setupMenu(true);
  await m.CC.setupMenu(false);
  assert.equal(m.items.size, 0);
});
