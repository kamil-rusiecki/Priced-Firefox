# AMO listing — English

**Name:** Priced — price converter

**Summary (max 250 chars):**
Select a price on any page, like "€49.99", and Priced instantly shows it in your currency. Rates from the National Bank of Poland. No tracking: selected text never leaves your browser.

**Description:**
Priced brings Opera's price converter to Firefox. Select an amount on any web page and a small bubble next to it shows the price in your currency.

Features:
- recognises prices in many formats: $49.99, 49,99 €, 1 234,56 zł, USD 1,234.50, CHF 1'299.–, ¥12,800, R$ 59,90, ₹1,23,456, $5k…
- converts to the currency you choose (by default the one that matches your browser language),
- works out what "$" or "kr" means from the site's domain and language, and remembers your choice per site,
- shows the result in the right-click menu too; click it to copy the amount,
- keeps working offline with the last downloaded rates,
- light and dark themes.

Rates: mid rates of the National Bank of Poland (NBP), table A (every business day) and table B (weekly, 100+ currencies).

Privacy: prices are recognised entirely inside your browser. The add-on never sends the text you select or the pages you visit anywhere. Its only network requests download exchange rate tables from api.nbp.pl.

Why access to all websites? Without it the add-on can't see what you select or show the bubble next to it.

**Categories:** Shopping
**Tags:** currency, converter, prices, exchange rates, shopping
**License:** MIT
**Homepage:** https://github.com/kamil-rusiecki/Priced-Firefox
**Support site (bug reports):** https://github.com/kamil-rusiecki/Priced-Firefox/issues

---

## Notes for reviewers

- No build step, no minification, no third-party libraries: the submitted files are the source. Public repository: https://github.com/kamil-rusiecki/Priced-Firefox
- Network access: `fetch()` to `https://api.nbp.pl/api/exchangerates/tables/{A,B}/?format=json` from the background script only (the API sends `Access-Control-Allow-Origin: *`, so no host permission is requested for it).
- The content script (`<all_urls>`, all frames) only reads the current selection after a mouse-up, parses it locally (`src/shared/parser.js`) and renders a bubble in a closed shadow root. It does not read or modify page content otherwise.
- `clipboardWrite` is used for the copy button and the context-menu entry.
- `data_collection_permissions.required = ["none"]`; `strict_min_version` is 140, which causes one linter warning about Firefox for Android (the add-on is desktop-only).
- To test: select any price on a shopping site, e.g. "$49.99". The options page sets the target currency.
