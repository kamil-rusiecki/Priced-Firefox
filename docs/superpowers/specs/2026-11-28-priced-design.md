# Priced — projekt (zatwierdzony 28.11.2026)

## Kontekst

Opera ma wbudowaną funkcję: zaznaczasz na stronie cenę (np. „$49.99”), a obok zaznaczenia pojawia się dymek z kwotą w Twojej walucie. Firefox tego nie ma. Priced odtwarza to zachowanie jako wtyczka Firefoksa, **publikowana publicznie na addons.mozilla.org (AMO)**.

Decyzje użytkownika:
- Odbiorcy: **publicznie na AMO** (wpis w sklepie, recenzja Mozilli, UI PL + EN).
- Zakres: **tylko waluty** (bez jednostek, stref czasowych, krypto).
- **Jedna waluta docelowa** wybierana w ustawieniach (domyślnie wg języka przeglądarki; `pl` → PLN).
- Podejście: **A + menu** — automatyczny dymek przy zaznaczeniu + pozycja w menu kontekstowym z wynikiem + ustawienie do wyłączenia automatycznego dymka.
- ID wtyczki: **losowy UUID**.

Stan wyjściowy: `/Users/kamil/Documents/GIT/Priced-Firefox` jest pusty, bez gita. Na maszynie: Firefox 161, Homebrew; **brak Node.js**.

## Cele / poza zakresem / anty-cele

**Cele**
- Zaznaczenie ceny → w ≤ ~300 ms dymek „≈ 203,77 zł” obok zaznaczenia.
- Rozpoznawanie typowych zapisów: `$49.99`, `49,99 €`, `1 234,56 zł`, `USD 1,234.50`, `CHF 1'299.–`, `¥12,800`, `£5`, `1.299,00 EUR`, `R$ 59,90`, `C$20`, `100 dolarów`/`100 euro` (podstawowe słowa PL/EN).
- Pozycja w menu kontekstowym „≈ 203,77 zł (50,00 USD)” — widoczna tylko gdy zaznaczenie to cena; kliknięcie kopiuje wynik.
- Działa offline na kursach z pamięci podręcznej; pokazuje datę kursu.

**Poza zakresem (v1)**: jednostki, strefy czasowe, krypto, wiele walut docelowych, zakresy cen („$10–20” → tylko pierwsza kwota), zaznaczenia w `<input>/<textarea>`, przeglądarka PDF Firefoksa (pdf.js), Firefox na Androida, automatyczne przeliczanie wszystkich cen na stronie.

**Anty-cele**
- Wysyłanie zaznaczonego tekstu lub adresów stron gdziekolwiek — parsowanie wyłącznie lokalnie; jedyny ruch sieciowy to tabele NBP.
- Dymek przy zaznaczaniu tekstu, który nie jest ceną (fałszywe trafienia gorsze niż pominięcia).
- Wpływ na wygląd/zachowanie stron i odwrotnie.

## Podejścia (rozważone)

| | Opis | Za | Przeciw |
|---|---|---|---|
| **A + menu (wybrane)** | Skrypt treści na wszystkich stronach pokazuje dymek; dodatkowo pozycja w menu kontekstowym | Zachowanie jak w Operze; menu dla osób, które wyłączą dymek | Uprawnienie „dostęp do danych na wszystkich stronach”, dokładniejsza recenzja AMO |
| A — tylko dymek | Bez menu | Mniej kodu | Nic dla osób, które nie chcą dymków |
| B — tylko menu | `menus.onShown` wpisuje wynik w tytuł pozycji | — | Zawsze dodatkowy klik. Okazało się też, że Firefox podaje `selectionText` w `onShown` **tylko z uprawnieniem do strony**, więc B nie oszczędza uprawnień — przewaga znika |

## Projekt

### Decyzje techniczne (moje, do korekty)
- **Manifest V3**, ID = losowy UUID `{…}` w `browser_specific_settings.gecko.id`.
- `browser_specific_settings.gecko.data_collection_permissions: { required: ["none"] }` (wymóg AMO dla nowych wtyczek od 3.11.2025) i `strict_min_version: "140.0"` (obejmuje ESR 140). Świadomie akceptujemy jedno ostrzeżenie lintera `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` (Android wymaga 142, ale Androida nie wspieramy; bez `gecko_android`).
- **Czysty JavaScript, bez budowania, bez zależności runtime** → AMO nie wymaga kodu źródłowego osobno. Moduły współdzielone jako klasyczne skrypty dopisujące do `globalThis.Priced`, z gałęzią `module.exports` dla Node — ten sam plik w skrypcie treści, w tle i w testach.
- **Kursy: API NBP**, tabela A (dni robocze) + B (środy). Sprawdzone na żywo: `GET https://api.nbp.pl/api/exchangerates/tables/{A|B}/?format=json` → `[{table, no, effectiveDate, rates:[{currency, code, mid}]}]`, `mid` = PLN za 1 jednostkę. Przeliczenie krzyżowe przez PLN (PLN = 1). API ma `Access-Control-Allow-Origin: *` → **bez** `host_permissions` dla NBP.
  - Pomijamy `XDR` (SDR MFW, nie waluta).
  - Pomijamy kursy z < 3 cyframi znaczącymi (np. MGA 0.0009, VES 0.0044, LBP 0.000046, IRR 0.0000021) — błąd 1–6 %; takie waluty traktowane jak nieobsługiwane.
- Narzędzia dev: Node LTS przez Homebrew, `web-ext` jako devDependency, testy `node --test`.
- Licencja MIT.

### Manifest — uprawnienia i pliki
- `permissions`: `storage`, `menus`, `clipboardWrite`
- `content_scripts`: `matches: ["<all_urls>"]`, `all_frames: true`, `run_at: "document_idle"`, js w kolejności: `src/shared/currencies.js`, `src/shared/parser.js`, `src/shared/format.js`, `src/content/popup.js`
- `background.scripts`: **jawna lista w kolejności** (manifest nie przyjmuje wzorców): `src/shared/currencies.js`, `src/shared/parser.js`, `src/shared/format.js`, `src/background/rates.js`, `src/background/menu.js`, `src/background/main.js`. Wszystkie listenery (`runtime.onInstalled/onStartup/onMessage`, `menus.onShown/onHidden/onClicked`, `storage.onChanged`) rejestrowane synchronicznie na najwyższym poziomie skryptu, nigdy po `await`.
- `options_ui.page`: `src/options/options.html`; `default_locale: "en"`; ikony SVG + PNG 48/96/128.

### Struktura plików
```
manifest.json
_locales/{en,pl}/messages.json
icons/icon.svg, icon-{48,96,128}.png
src/shared/currencies.js   # kody, symbole, słowa, niejednoznaczności, TLD→waluta, locale→waluta
src/shared/parser.js       # parsePrice(text, ctx) — czysta funkcja
src/shared/format.js       # convert(), formatMoney() (Intl.NumberFormat), filtr XDR/kursów zgrubnych
src/background/rates.js    # pobieranie NBP A+B, cache, odświeżanie
src/background/menu.js     # menu kontekstowe
src/background/main.js     # onInstalled, wiadomości (convert, copy, refreshRates)
src/content/popup.js       # wykrycie zaznaczenia, dymek w Shadow DOM
src/options/options.{html,js,css}
test/*.test.js, test/fixtures/nbp-{a,b}.json
test/pages/prices.html + test/pages/autoselect.js   # skrypt osobno (bez INLINE_SCRIPT)
package.json (z "webExt.ignoreFiles"), README.md, LICENSE, .gitignore
docs/superpowers/specs/2026-11-28-priced-design.md   # kopia sekcji projektu
store/listing-{pl,en}.md
```
`package.json` → `"webExt": { "ignoreFiles": ["test", "docs", "store", "package.json", "package-lock.json", "README.md", "node_modules"] }`, żeby `web-ext build/lint` nie pakowały plików deweloperskich.

### Rozpoznawanie ceny — `parsePrice(text, ctx)`
`ctx = { hostname, pageLang, siteOverrides }` → `{ amount, currency, candidates, ambiguous, symbol, matched } | null`
1. Odrzuć pusty tekst lub dłuższy niż 64 znaki. Normalizuj spacje (NBSP, U+202F, U+2009) do zwykłej.
2. Znajdź **pierwsze** wystąpienie `[znacznik] liczba [mnożnik] [znacznik]` — znacznik waluty (kod ISO z listy obsługiwanych, symbol lub słowo) dokładnie po jednej stronie. Tekst wokół dozwolony („Cena: $49.99 brutto”), ale z granicami słów (`USDA 5`, `v2.5` nie trafiają).
3. Symbole (start): `$ US$ C$ CA$ A$ AU$ NZ$ HK$ S$ R$ MX$ € £ ¥ 円 元 ₹ ₩ ₴ ₺ ₪ ₽ ฿ ₱ ₫ zł zl Kč Ft kr Fr. CHF lei Rp RM`. Słowa: `dolar/dolarów/dollars`, `euro`, `złotych`, `funtów/pounds`, `franków`, `koron` itp.
4. **Separatory**: oba `.` i `,` → ostatni dziesiętny. Jeden separator + dokładnie 3 cyfry → tysiące. 1–2 cyfry → dziesiętny. Spacja i `'` jako tysiące. `,–` / `.-` = ,00. Mnożniki `k`, `tys.`, `mln`, `M` tylko bezpośrednio po liczbie.
5. **Niejednoznaczne** (`$`, `kr`, `¥`, `Fr.`): zapamiętany wybór dla witryny → TLD (`.ca`→CAD, `.au`→AUD, `.nz`→NZD, `.mx`→MXN, `.ar`→ARS, `.cl`→CLP, `.co`→COP, `.sg`→SGD, `.hk`→HKD, `.se`→SEK, `.no`→NOK, `.dk`→DKK, `.is`→ISK, `.cn`→CNY) → region z `<html lang>` → domyślnie USD/SEK/JPY/CHF. Zwraca `candidates`.
6. Waluta nieobsługiwana albo równa docelowej → brak dymka.

### Kursy — `rates.js`
- Cache w `storage.local`: `{ fetchedAt, A: {effectiveDate, rates:{CODE: mid}}, B: {...} }`.
- `ensureRates()`: brak cache lub starszy niż 6 h → pobierz A i B równolegle (timeout 8 s). Błąd sieci → stary cache + `stale: true`; brak cache i sieci → błąd „brak kursów”.
- Prefetch w `onInstalled` i `onStartup`. Tabela A ma pierwszeństwo przed B. Wynik niesie datę tabeli faktycznie użytej (+ flaga `weekly`, gdy któraś waluta z B).

### Komunikacja
- Skrypt treści parsuje lokalnie (szybkie odrzucenie bez budzenia tła). Przy trafieniu: `runtime.sendMessage({type:"convert", amount, from})` → tło: `ensureRates()` + `convert()` → `{ formatted, value, to, rateDate, weekly, stale }`, `{ unsupported: true }` albo `{ error }`.
- Ustawienia (waluta docelowa, przełączniki, `siteOverrides`) skrypt treści czyta ze `storage.local` + `storage.onChanged`.
- Skrypt treści trzyma ostatni wynik dla bieżącego zaznaczenia i odpowiada na `{type:"getSelectionResult"}` (dla menu).
- **Kopiowanie przez tło**: `{type:"copy", text}` → `navigator.clipboard.writeText` w tle (uprawnienie `clipboardWrite`). Clipboard API nie istnieje w skryptach treści na stronach http. Jeśli tło zawiedzie → w skrypcie treści `document.execCommand("copy")` z tymczasowym polem w shadow root.

### Dymek (skrypt treści)
```
┌───────────────────────────────┐
│ ≈ 203,77 zł             [⧉]  │
│ 50,00 USD ▾ · NBP 27.11.2026  │
└───────────────────────────────┘
```
- Wyzwalacze: `mouseup` i `dblclick` (`setTimeout 0`). **Nie filtrujemy po `isTrusted`** (pozwala na testy ze zdarzeniami syntetycznymi; dymek nie wykonuje żadnych wrażliwych akcji). Pomijamy przy wyłączonym `autoPopup`, zaznaczeniu w `input/textarea/[contenteditable]` lub kliknięciu w sam dymek.
- Host `<priced-popup>` w `document.documentElement`, **zamknięty Shadow DOM**, kluczowe style hosta inline z `!important` (`all: initial; position: absolute; z-index: 2147483647; …`) — CSS strony wygrywa z `:host`. Style wewnętrzne: element `<style>` z **ustawionym `textContent` przed wstawieniem** (bug 1706787, CSP); bez `adoptedStyleSheets` (błędy w skryptach treści).
- **`mousedown` wewnątrz shadow root → `preventDefault()`**, żeby kliknięcie w dymek nie zwijało zaznaczenia i nie zamykało dymka.
- Pozycja: `range.getBoundingClientRect()` + scroll; nad zaznaczeniem, pod nim przy braku miejsca, przycięcie do okna.
- „USD ▾” otwiera listę (`candidates`, potem wszystkie waluty); wybór przelicza ponownie i dla symboli niejednoznacznych zapisuje `siteOverrides[hostname][symbol] = code`.
- `⧉` → kopiowanie (wyżej), ikona na chwilę ✓.
- Ukrywanie: `mousedown` poza dymkiem, `Escape`, zwinięcie zaznaczenia, `resize`.
- Motyw jasny/ciemny (`prefers-color-scheme`), teksty `browser.i18n`, liczby `Intl.NumberFormat(uiLocale, {style:"currency", currency})`.
- Błąd → krótki komunikat; `stale` → dopisek „(kurs z pamięci)”; `weekly` → „kurs tygodniowy”.

### Menu kontekstowe (tło)
- Firefox **zapisuje pozycje menu event page’a i odtwarza je sam przy starcie** — `create` przy każdym starcie dałby błąd „menu id already exists”. Dlatego: w `onInstalled` → `menus.removeAll()` + `menus.create({id:"priced", contexts:["selection"], visible:false, title:…})`, jeśli `contextMenu` włączone; przełącznik w ustawieniach → `create`/`remove` z `storage.onChanged` w tle.
- `menus.onShown`: zapytaj skrypt treści tej ramki `tabs.sendMessage(tabId, {type:"getSelectionResult"}, {frameId: info.frameId})` (spójne z dymkiem, zna `<html lang>`); gdy brak odpowiedzi → parsuj `info.selectionText` w tle z `hostname` z `info.frameUrl ?? info.pageUrl`. Cena → `menus.update(title: "≈ 203,77 zł (50,00 USD)", visible:true)`, inaczej `visible:false`; potem `menus.refresh()`. Przy pobieraniu kursów: „Pobieranie kursu…”, aktualizacja po pobraniu, jeśli to samo otwarcie menu (licznik otwarć).
- `menus.onHidden` → `update(visible:false)` (żeby stary tytuł nie wracał).
- `menus.onClicked` → kopiowanie wyniku.
- Bez uprawnienia do strony `selectionText` jest puste → pozycja ukryta.

### Ustawienia (`options_ui`)
- Waluta docelowa (lista obsługiwanych + PLN, nazwy przez `Intl.DisplayNames`).
- Przełączniki: dymek po zaznaczeniu (wł.), wynik w menu kontekstowym (wł.).
- Zapamiętane wybory dla witryn, z usuwaniem.
- Źródło kursów (NBP), data ostatniej aktualizacji, „Odśwież teraz”.
- **Kontrola uprawnień**: `permissions.contains({origins:["<all_urls>"]})`; jeśli użytkownik odebrał dostęp do stron (możliwe od Fx 127) → ostrzeżenie + przycisk `permissions.request`.
- Domyślna waluta przy instalacji: `browser.i18n.getUILanguage()` → mapa w `currencies.js` (`pl`→PLN, `cs`→CZK, `hu`→HUF, `en-GB`→GBP, `en-US`/`en`→USD, języki strefy euro → EUR, `sv`→SEK, `nb/nn`→NOK, `da`→DKK, `ja`→JPY, `uk`→UAH…; brak → USD).

### Prywatność / AMO
- Zaznaczony tekst i adresy nigdy nie opuszczają przeglądarki; jedyne żądania: `api.nbp.pl`.
- Opis wpisu wyjaśnia, po co dostęp do wszystkich stron.
- Wysyłkę na AMO (konto, klucze API, kliknięcie „Submit”) robi użytkownik; przygotowuję `.zip` (`web-ext build`) i teksty PL/EN.

## Kroki wdrożenia
1. **Wymaga zgody (zatwierdzenie planu = zgoda):** `brew install node`, potem w projekcie `npm i -D web-ext`. Do tego `git init`, `.gitignore`, `package.json` (skrypty `test`, `lint`, `start`, `build`; `webExt.ignoreFiles`).
2. `currencies.js` + `parser.js` metodą TDD — tabela przypadków: zapisy z „Cele”, separatory, niejednoznaczności (TLD/lang/override), fałszywe trafienia (`v2.5`, `USDA 5`, `100%`, `12.05.2026`, numery telefonów, długie zdania).
3. `format.js` (convert/formatMoney, filtr XDR i kursów zgrubnych) + `rates.js` z testami na fixture JSON NBP (mock `fetch`, stary cache, błąd sieci, timeout).
4. `manifest.json` (UUID), `_locales`, `main.js`, ikony.
5. `popup.js` + `test/pages/prices.html` i `autoselect.js`: `?autoselect=N` zaznacza N-tą cenę i co 500 ms (do 15 s) wysyła `mouseup`, aż w DOM pojawi się `<priced-popup>` (web-ext otwiera stronę przed instalacją wtyczki).
6. `menu.js`, strona ustawień.
7. README, LICENSE, `store/listing-{pl,en}.md`, kopia projektu w `docs/superpowers/specs/`, pierwszy commit.
8. `web-ext lint`, `web-ext build` → `.zip`.

## Weryfikacja
- `npm test` — testy parsera, przeliczeń i kursów zielone.
- `npx web-ext lint` — 0 błędów; jedyne dopuszczalne ostrzeżenie: `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION`.
- `npx web-ext run --firefox=/Applications/Firefox.app/Contents/MacOS/firefox --start-url "file://…/test/pages/prices.html?autoselect=1"` → zrzut ekranu okna Firefoksa: dymek z poprawną kwotą i datą NBP. Powtórzyć dla kilku `autoselect` (USD, EUR z przecinkiem, `$` na stronie `lang="en-CA"` → CAD, nie-cena → brak dymka).
- Ręcznie (użytkownik, ok. 5 min): cena na prawdziwym sklepie i na stronie ze ścisłym CSP (np. GitHub) → dymek z poprawnym wyglądem; kliknięcie ⧉ na stronie http i https kopiuje; prawy klik → pozycja menu z wynikiem, kliknięcie kopiuje; po restarcie Firefoksa menu dalej działa (bez błędu „already exists”); przełączniki w ustawieniach; tryb ciemny.
- Offline: po pierwszym pobraniu odciąć sieć → dymek działa z dopiskiem „kurs z pamięci”.

## Zmiany w trakcie wdrożenia

- **Reguła zaokrągleń NBP:** zamiast „< 3 cyfry znaczące” stosowany jest względny błąd zaokrąglenia > 0,5 % przy założeniu co najmniej 4 miejsc po przecinku. Pierwotna reguła wycinała niesłusznie PHP (0.064 to w rzeczywistości 0.0640). Pomijane są: XDR, MGA, VES, LBP, IRR.
- **Polityka odświeżania:** kursy młodsze niż 6 h są używane bez zmian. Kursy młodsze niż 72 h są używane od razu, a w tle trwa odświeżanie, więc dymek nie czeka na sieć. Starsze kursy wymagają pobrania (z limitem czasu 8 s). Po nieudanym pobraniu przez 5 minut nie ma kolejnych prób.
- **Zapis indyjski** (`₹1,23,456`) jest obsługiwany.
- **Kody, które są też zwykłymi słowami** (`TOP`, `ALL`, `CVE`, `AMD`, `PEN`…), liczą się tylko po liczbie. `Fr`/`Fr.` też tylko po liczbie, bo „Fr 12.05” to niemiecka data.
- **Skrypty strony** ładują także `format.js`, do formatowania kwoty źródłowej przy braku kursów.
- **Ikony:** manifest używa SVG. PNG 128 px jest tylko do wpisu na AMO (`store/icon-128.png`).
- **Strony `file://`:** skrypty wtyczek MV3 nie są na nich uruchamiane, dlatego test e2e serwuje strony testowe przez http.
- **Weryfikacja e2e:** zamiast `web-ext run` i zrzutów okna używany jest WebDriver BiDi (`test/e2e/bidi.mjs`). Firefox działa bez okna, a wynik to zrzuty stron z dymkiem. Strona ustawień jest pokazywana przez http z atrapą API `browser`, bo BiDi nie otwiera `moz-extension://`.
- **`menus.onShown`** sprawdza `info.contexts`, a nie `menuIds`. Ukryte pozycje nie trafiają do `menuIds`, co potwierdza kod źródłowy Firefoksa (`ext-menus.js`).
- **Nazwa:** projekt i wtyczka nazywały się pierwotnie „CenaCheck”. Przed publikacją nazwę zmieniono na **Priced**: tekstami interfejsu, przestrzenią nazw `globalThis.Priced`, elementem `<priced-popup>` i identyfikatorem menu `priced-convert`. ID wtyczki (UUID) pozostało bez zmian.
