// End-to-end check in a real, headless Firefox driven over WebDriver BiDi
// (no extra dependencies: Node's built-in WebSocket).
//
//   node test/e2e/bidi.mjs [case,case,...]  [--headed] [--file] [--verbose]
//
// For each case it opens test/pages/prices.html?autoselect=<case>, waits for
// the page to report "popup:shown"/"popup:none" in its title and saves a
// screenshot to test/e2e/out/<case>.png. Case "options" screenshots the
// options page (served over http with a stubbed `browser` API, because
// WebDriver may not open moz-extension:// pages). --light forces the light
// colour scheme. Environment: FIREFOX=/path/to/firefox.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const firefoxBin = process.env.FIREFOX || '/Applications/Firefox.app/Contents/MacOS/firefox';
const outDir = path.join(root, 'test', 'e2e', 'out');
const args = process.argv.slice(2);
const headed = args.includes('--headed');
const useHttp = !args.includes('--file'); // MV3 content scripts don't run on file:// pages
const verbose = args.includes('--verbose');
const cases = (args.find((a) => !a.startsWith('--')) || '1,2,4,5,6,10,13,14,16,frame,3,11,12,15,18,interact,options').split(',');
const light = args.includes('--light');

const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const addonId = manifest.browser_specific_settings.gecko.id;
const port = 9300 + Math.floor(Math.random() * 600);

const profile = mkdtempSync(path.join(tmpdir(), 'priced-ff-'));
writeFileSync(path.join(profile, 'user.js'), [
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("browser.startup.homepage_override.mstone", "ignore");',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
  'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
  'user_pref("browser.aboutwelcome.enabled", false);',
  light ? 'user_pref("layout.css.prefers-color-scheme.content-override", 1);' : 'user_pref("layout.css.prefers-color-scheme.content-override", 0);',
].join('\n'));

const ffArgs = ['-no-remote', '-profile', profile, `--remote-debugging-port=${port}`, '--window-size=1000,760'];
if (!headed) ffArgs.unshift('--headless');
const ff = spawn(firefoxBin, [...ffArgs, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let ffLog = '';
ff.stderr.on('data', (d) => { ffLog += d; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });
      return ws;
    } catch (_) {
      await sleep(500);
    }
  }
  throw new Error(`could not connect to Firefox on port ${port}\n${ffLog.slice(-2000)}`);
}

let ws;
let server;
let optionsUrl = '';
let nextId = 1;
const pending = new Map();

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}

async function evaluate(context, expression) {
  const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true });
  if (r.type === 'exception') throw new Error(`${expression}: ${JSON.stringify(r.exceptionDetails.text)}`);
  return r.result && 'value' in r.result ? r.result.value : undefined;
}

async function screenshot(context, name) {
  const { data } = await send('browsingContext.captureScreenshot', { context });
  const file = path.join(outDir, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

const rectOf = (context, selector) =>
  evaluate(context, `JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`).then(JSON.parse);

const popupShown = (context) =>
  evaluate(context, `(() => { const h = document.querySelector('priced-popup'); return !!h && getComputedStyle(h).display !== 'none'; })()`);

async function click(context, x, y) {
  await send('input.performActions', {
    context,
    actions: [{
      type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [
        { type: 'pointerMove', x: Math.round(x), y: Math.round(y) },
        { type: 'pointerDown', button: 0 },
        { type: 'pointerUp', button: 0 },
      ],
    }],
  });
}

async function drag(context, x1, y, x2) {
  await send('input.performActions', {
    context,
    actions: [{
      type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [
        { type: 'pointerMove', x: Math.round(x1), y: Math.round(y) },
        { type: 'pointerDown', button: 0 },
        { type: 'pointerMove', x: Math.round((x1 + x2) / 2), y: Math.round(y), duration: 100 },
        { type: 'pointerMove', x: Math.round(x2), y: Math.round(y), duration: 100 },
        { type: 'pointerUp', button: 0 },
      ],
    }],
  });
}

// Real mouse input: drag-select a price, open the currency list, pick a
// currency (remembered for the site), copy the result.
async function interactCase(context, pageUrl) {
  const report = (step, ok, file) => console.log(`${step.padEnd(22)} ${ok ? 'OK  ' : 'FAIL'} ${file ? path.relative(root, file) : ''}`);

  await send('browsingContext.navigate', { context, url: pageUrl, wait: 'complete' });
  await sleep(500);
  let r = await rectOf(context, '[data-case="14"]');
  await send('script.evaluate', { expression: `document.querySelector('[data-case="14"]').scrollIntoView({block:'center'})`, target: { context }, awaitPromise: false });
  await sleep(200);
  r = await rectOf(context, '[data-case="14"]');
  await drag(context, r.left + 1, r.top + r.height / 2, r.right - 1);
  await sleep(900);
  report('drag-select $20', await popupShown(context), await screenshot(context, 'interact-1-drag'));

  const h = await rectOf(context, 'priced-popup');
  await click(context, h.left + 40, h.bottom - 17); // "20,00 USD ▾"
  await sleep(600);
  const pickerOpen = (await rectOf(context, 'priced-popup')).height > h.height + 40;
  report('open currency list', pickerOpen, await screenshot(context, 'interact-2-picker'));

  const h2 = await rectOf(context, 'priced-popup');
  // Second suggested option (CAD), measured from the box's top edge once the
  // list is open: header ≈ 80 px, rows ≈ 25.5 px.
  await click(context, h2.left + 60, h2.top + 128);
  await sleep(900);
  report('pick CAD', await popupShown(context), await screenshot(context, 'interact-3-picked'));

  const h3 = await rectOf(context, 'priced-popup');
  await click(context, h3.right - 8 - 14, h3.top + 8 + 14); // copy button
  await sleep(300);
  report('copy', await popupShown(context), await screenshot(context, 'interact-4-copied'));

  // Same site again: the $ sign should now resolve to CAD by itself.
  await send('browsingContext.navigate', { context, url: `${pageUrl}?autoselect=14`, wait: 'complete' });
  const until = Date.now() + 15000;
  while (Date.now() < until && !(await evaluate(context, 'document.title')).startsWith('popup:')) await sleep(250);
  await sleep(250);
  report('remembered for site', await popupShown(context), await screenshot(context, 'interact-5-remembered'));

  // Click elsewhere closes the bubble.
  await click(context, 20, 20);
  await sleep(300);
  report('click outside closes', !(await popupShown(context)), null);
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  ws = await connect();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') p.reject(new Error(`${p.method}: ${msg.error} ${msg.message}`));
      else p.resolve(msg.result);
    } else if (msg.method === 'log.entryAdded' && verbose) {
      const e = msg.params;
      console.log(`[${e.level}] ${e.text}${e.source && e.source.realm ? '' : ''}`);
    }
  };

  await send('session.new', { capabilities: {} });
  if (verbose) await send('session.subscribe', { events: ['log.entryAdded'] });
  const installed = await send('webExtension.install', { extensionData: { type: 'path', path: root } });
  console.log(`installed ${installed.extension}`);

  const tree = await send('browsingContext.getTree', {});
  const context = tree.contexts[0].context;
  let pageUrl = pathToFileURL(path.join(root, 'test', 'pages', 'prices.html')).href;
  if (useHttp) {
    const pagesDir = path.join(root, 'test', 'pages');
    server = createServer((req, res) => {
      const urlPath = new URL(req.url, 'http://x').pathname;
      const name = path.basename(urlPath) || 'prices.html';
      try {
        let body;
        if (urlPath.startsWith('/src/') || urlPath.startsWith('/_locales/')) {
          const file = path.join(root, path.normalize(urlPath).replace(/^\/+/, ''));
          if (!file.startsWith(root)) throw new Error('outside');
          body = readFileSync(file);
          if (urlPath.endsWith('options.html')) {
            body = String(body).replace('<script src="../shared/currencies.js">', '<script src="/stub.js"></script>\n  <script src="../shared/currencies.js">');
          }
        } else if (name === 'stub.js') {
          body = readFileSync(path.join(root, 'test', 'e2e', 'browser-stub.js'));
        } else {
          body = readFileSync(path.join(pagesDir, name));
        }
        const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8';
        res.writeHead(200, { 'content-type': type });
        res.end(body);
      } catch (_) {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    pageUrl = `http://127.0.0.1:${server.address().port}/prices.html`;
    optionsUrl = `http://127.0.0.1:${server.address().port}/src/options/options.html`;
  }

  // Give the background script a moment to download the NBP tables.
  await sleep(1500);

  const results = [];
  for (const c of cases) {
    if (c === 'interact') {
      await interactCase(context, pageUrl);
      continue;
    }
    if (c === 'options') {
      await send('browsingContext.navigate', { context, url: optionsUrl, wait: 'complete' });
      await sleep(800);
      const file = await screenshot(context, 'options');
      console.log(`options  ${path.relative(root, file)}`);
      continue;
    }
    const timeout = ['11', '12', '3', '18'].includes(c) ? 4000 : 15000;
    await send('browsingContext.navigate', {
      context, url: `${pageUrl}?autoselect=${c}&timeout=${timeout}`, wait: 'complete',
    });
    let title = '';
    const until = Date.now() + timeout + 5000;
    while (Date.now() < until) {
      title = await evaluate(context, 'document.title');
      if (title.startsWith('popup:')) break;
      await sleep(250);
    }
    await sleep(250); // let the fade-in finish
    const file = await screenshot(context, `case-${c}`);
    results.push({ case: c, outcome: title, file });
    console.log(`${c.padEnd(8)} ${title.padEnd(22)} ${path.relative(root, file)}`);
  }

  await send('session.end', {}).catch(() => {});
  return results;
}

main()
  .then(() => { process.exitCode = 0; })
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(async () => {
    try { ws && ws.close(); } catch (_) { /* ignore */ }
    if (server) server.close();
    ff.kill('SIGTERM');
    await sleep(800);
    rmSync(profile, { recursive: true, force: true });
  });
