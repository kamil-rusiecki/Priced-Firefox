// Test helper (not part of the extension): ?autoselect=N selects case N and
// sends a mouseup every 500 ms until the Priced bubble appears, because
// web-ext / WebDriver may open the page before the add-on is installed.
// The outcome goes to document.title: "popup:shown N" or "popup:none N".
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const wanted = params.get('autoselect');
  const frame = document.querySelector('iframe[data-frame]');
  if (frame) frame.src = 'frame.html' + (wanted === 'frame' ? '?autoselect=1' : '');
  if (!wanted || wanted === 'frame') {
    window.addEventListener('message', (e) => {
      if (e.data && e.data.pricedTest) document.title = e.data.pricedTest;
    });
    return;
  }

  const target = document.querySelector(`[data-case="${wanted}"]`);
  if (!target) return;
  const timeoutMs = Number(params.get('timeout')) || 15000;
  const started = Date.now();

  function report(text) {
    document.title = text;
    if (window.parent !== window) window.parent.postMessage({ pricedTest: text }, '*');
  }

  function select() {
    if (target.tagName === 'INPUT') {
      target.focus();
      target.select();
      return;
    }
    target.scrollIntoView({ block: 'center' });
    const range = document.createRange();
    range.selectNodeContents(target);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function attempt() {
    select();
    const r = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true, cancelable: true, composed: true, button: 0,
      clientX: r.right - 1, clientY: r.bottom - 1,
    }));
    setTimeout(() => {
      const host = document.querySelector('priced-popup');
      if (host && getComputedStyle(host).display !== 'none') {
        report(`popup:shown ${wanted}`);
      } else if (Date.now() - started > timeoutMs) {
        report(`popup:none ${wanted}`);
      } else {
        attempt();
      }
    }, 500);
  }

  attempt();
})();
