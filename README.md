# Priced — przelicznik cen dla Firefoksa

Zaznacz cenę na dowolnej stronie, np. „$49.99”, a obok zaznaczenia pojawi się dymek z kwotą w Twojej walucie. Działa tak jak wbudowana funkcja przeglądarki Opera. Kursy pochodzą z Narodowego Banku Polskiego (NBP).

*Select a price on any web page and Priced shows it converted to your currency, like Opera's built-in converter. Rates: National Bank of Poland.*

## Co potrafi

- **Dymek przy zaznaczeniu:** „≈ 203,73 zł”, a pod spodem kwota źródłowa i data kursu NBP. Przycisk ⧉ kopiuje wynik.
- **Zmiana waluty:** kliknięcie „20,00 USD ⌄” otwiera listę walut. Przy niejednoznacznych znakach, takich jak `$`, `kr`, `¥` czy `Rs`, wybór zostaje zapamiętany dla danej strony.
- **Menu pod prawym przyciskiem:** pozycja „≈ 203,73 zł (49,99 USD)” pojawia się tylko wtedy, gdy zaznaczenie jest ceną. Kliknięcie kopiuje wynik.
- **Rozpoznawane zapisy:** `$49.99`, `49,99 €`, `1 234,56 zł`, `USD 1,234.50`, `CHF 1'299.–`, `¥12,800`, `R$ 59,90`, `₹1,23,456`, `5 tys. zł`, `100 dolarów`, `500 koron czeskich` i wiele innych.
- **Zgadywanie waluty dla `$`:** po domenie (`.ca` oznacza CAD, `.au` oznacza AUD) i po języku strony (`en-CA`).
- **Kursy:** tabela A NBP jest aktualizowana w dni robocze, tabela B (ponad 100 walut egzotycznych) raz w tygodniu. Kursy są pobierane co najwyżej co 6 godzin i działają też offline, z pamięci.
- **Wygląd:** jasny i ciemny motyw, interfejs po polsku i po angielsku.

## Prywatność

Zaznaczony tekst i adresy stron **nigdy nie opuszczają przeglądarki**, bo rozpoznawanie cen odbywa się lokalnie. Jedyne połączenia sieciowe to pobieranie tabel kursów z `api.nbp.pl`. W manifeście jest deklaracja `data_collection_permissions: none`.

Wtyczka potrzebuje dostępu do wszystkich stron, bo tylko w ten sposób może zobaczyć zaznaczenie i pokazać obok niego dymek.

## Ograniczenia

- Nie działa w polach tekstowych (`<input>`, `<textarea>`), w przeglądarce PDF Firefoksa ani na stronach `file://`. Firefox nie uruchamia tam skryptów wtyczek MV3.
- Przy zakresach („$10–20”) przeliczana jest tylko pierwsza kwota.
- Niektóre egzotyczne waluty z tabeli B są pomijane (np. MGA, VES, LBP, IRR), bo NBP podaje ich kurs tak zaokrąglony, że wynik byłby błędny o kilka procent.
- Wymaga Firefoksa 140 lub nowszego, tylko na komputerze.

## Rozwój

Wtyczka to czysty JavaScript bez kroku budowania. Do narzędzi potrzebny jest Node.js 20 lub nowszy.

```bash
npm install
```

```bash
npm test
```

```bash
npm run lint
```

```bash
npm start
```

```bash
npm run build
```

- `npm test` uruchamia testy jednostkowe rozpoznawania cen, przeliczeń i pobierania kursów (`node --test`).
- `npm run lint` uruchamia walidator AMO (`web-ext lint`). Jedyne oczekiwane ostrzeżenie dotyczy Androida.
- `npm start` uruchamia Firefoksa z wtyczką załadowaną tymczasowo. Strona do ręcznych testów to `test/pages/prices.html`, otwierana przez `http://` (np. `npx http-server test/pages`).
- `npm run build` tworzy plik `.zip` do wysłania na AMO w katalogu `web-ext-artifacts/`.

### Test end-to-end

```bash
npm run e2e
```

Test uruchamia Firefoksa bez okna przez WebDriver BiDi i instaluje wtyczkę. Następnie otwiera `test/pages/prices.html` przez lokalny serwer http, zaznacza ceny (także prawdziwym przeciągnięciem myszy), klika w dymek i zapisuje zrzuty ekranu w `test/e2e/out/`. Opcje: `--light` (jasny motyw), `--headed` (z oknem), lista przypadków jako pierwszy argument, np. `node test/e2e/bidi.mjs 1,13,interact`.

### Struktura

| Plik | Rola |
|---|---|
| `src/shared/currencies.js` | kody, symbole i nazwy walut, mapy region→waluta |
| `src/shared/parser.js` | `parsePrice(text, ctx)`: rozpoznawanie ceny w tekście |
| `src/shared/format.js` | przeliczenie przez PLN, formatowanie, filtr zbyt zaokrąglonych kursów |
| `src/background/rates.js` | pobieranie tabel NBP, pamięć podręczna, odświeżanie |
| `src/background/main.js` | ustawienia, obsługa wiadomości, schowek |
| `src/background/menu.js` | pozycja w menu kontekstowym |
| `src/content/popup.js` | dymek (zamknięty Shadow DOM) |
| `src/options/` | strona ustawień |

## Zgłoszenia błędów

https://github.com/kamil-rusiecki/Priced-Firefox/issues

## Licencja

MIT
