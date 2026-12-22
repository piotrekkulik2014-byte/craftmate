# Craftmate – wiedza o projekcie

Craftmate to aplikacja na Maca (Electron), która wpuszcza do Minecrafta Java 26.1.2 bota-gracza (Mineflayer).
Bot sam robi proste rzeczy, a trudniejsze planuje z pomocą AI. Autor: Piotrek 644381. Repozytorium:
`piotrekkulik2014-byte/craftmate` (publiczne). Strona: https://piotrekkulik2014-byte.github.io/craftmate/

## Warstwy
| warstwa | gdzie | co robi |
|---|---|---|
| Okno i system | `app/main.js`, `app/preload.js`, `app/shell/` | okno Electron, most `window.claude` do UI, aktualizacje (`updates.js`), tryb dewelopera (`code.js`) |
| Interfejs | `app/ui/index.html`, `renderer.js`, `style.css`, `i18n.js`, `prawo.js`, `podglad.html` | zakładki, kreator, panel, ustawienia, podgląd „co widzi AI” |
| Aplikacja (rdzeń) | `app/core/app.js`, `runner.js`, `defaults.js`, `models.js`, `thinker.js`, `team.js`, `team-worker.js`, `skin.js`, `lan.js`, `report.js`, `bridge.js` | start bota, ustawienia, modele AI, myśliciel, drużyna i rój, skin, LAN, zgłoszenia, most do aplikacji Claude |
| Mózg bota (v2) | `app/core/v2/lib/` | `core` (stan i bramka zabezpieczeń), `brain` (kolejka zadań, `B.ask`), `jobs` (zadania), `actions` (proste czynności), `move` (trasy), `world` (model świata), `build`, `combat`, `instinct` (odruchy), `commands` + `chat` (czat), `util` (np. `U.yesNo`), `kumple` (boty innych graczy), `teach`, `knowledge`, `store` |
| Wtyczki bota | `app/core/v2/plugins/` | `widok` (mapy PNG), `cwiczenia`, `oddzial` |
| Testy | `app/core/v2/test/t*.js`, `run-all.js` | uruchamia je CI; linia z „✗” = porażka |
| Budowanie | `build/` | `prawo.js` (regulamin i prywatność ze strony do `app/ui/prawo.js`), `make-patch.js`, `wersja.js`, `test-serwer.js`, `.dmg` |
| Strona | `site/` | `index.html` (jedna strona, własne tłumaczenia w JS, tablica planu `ROAD`), `wyglad.css` (wszystkie kolory, czcionki i ruch), `regulamin.html`, `prywatnosc.html`, `zrzut.png`, `wtyczki/` |
| Projektant strony | `projekt-strony/` | `projektant.html` + `serwer.py` – zapisuje tylko `site/wyglad.css`; działa tylko lokalnie |
| Wtyczki dla AI | `wtyczki/` | źródło tej wtyczki; `cm.py wtyczki` buduje pliki do pobrania w `site/wtyczki/` |

## Wydania
- `WYDANIE.txt`: `rodzaj: poprawka|aktualizacja|duza`, opcjonalnie `wersja: X.Y.Z`, opcjonalnie `kanal: jasdeverp`
  (bez tej linii = kanał główny). Pod spodem „# Co nowego – Craftmate X.Y.Z” i historia „# Wcześniej – …”.
- Każdy push na main = wydanie (`release.yml`): `node build/prawo.js`, testy, budowa, Releases.
- `strona.yml` publikuje `site/**` na GitHub Pages. `kanal-kolegi.yml` sam wlewa prośby kolegi do jego gałęzi
  `jasdeverp`, ale nigdy zmian w `.github/`, `site/`, `projekt-strony/`, `wtyczki/`, `LICENSE`, `app/update-repo.json`.
- Kanały w aplikacji i na stronie: „Stabilna” (main, zalecana) i „Nightly” (jasdeverp, eksperymentalna).
- Aktualizacje nie instalują się w trakcie gry: aplikacja tylko informuje, instalacja przy następnym starcie albo po kliknięciu.
- Plan do 4.0 jest w trzech miejscach naraz: `app/core/defaults.js` (`roadmap`), `site/index.html` (`ROAD`),
  `PLAN-4.0.md`. „Następna” wersja przesuwa się, gdy poprawka zajmie jej numer (`cm.py new` robi to sam).

## Tłumaczenia
- Aplikacja: `app/ui/i18n.js`, wiersze `['pl','en','de','es']`, a wzorce z liczbami jako regex w `PATTERNS`.
  Każdy polski napis w `index.html` (też `aria-label`, `title`, `placeholder`) musi mieć wiersz – pilnuje test t12
  (`cm.py i18n` sprawdza to samo przed wysłaniem).
- Strona: osobny słownik w JS w `site/index.html`, 4 języki.
- Bot w grze mówi po polsku.

## Prawo i prywatność
- Regulamin i polityka są w aplikacji i trzeba je zaakceptować przy pierwszym starcie (`#legal`); podbicie
  `<meta name="wersja-prawa">` wymusza ponowną akceptację. `legalOk()` blokuje wejście bota do gry do akceptacji.
- Udostępnianie danych jest opcjonalne, domyślnie wyłączone i na razie nic nie wysyła. Tekst ma to mówić uczciwie.

## Ważne funkcje
- Kolejka zadań z pytaniami (`B.ask`, odpowiedzi tak/nie przez `U.yesNo`; samo „zrób”/„dawaj” = tak, ale
  „zrób kopalnię” to polecenie). Niszczące polecenia właściciela: jedno „na pewno?”.
- Drużyna do 5 botów, rój do 20 (wątki `team-worker.js`, wspólne zajmowanie drzew i rud przez `kumple`).
- Instinct++ (`Instinct` w `app/core/thinker.js`, pamięć `instynkt.json`): prośby, które model rozwiązał i które się udały
  (≥ 2 sukcesy, ≥ 75%), bot robi potem sam, bez modelu; liczby podmienia, pomija pozycje i zgody. Flaga `lab.instinctpp`.
- Dodatkowe boty (`cfgFor` w `team.js`): mniejszy zasięg widzenia (drużyna 8, rój 6), `app.extraBot`; w roju wolniejsze
  migawki chunków (`world.js`, `opts.light`), bez obserwowania folderu wtyczek.
- Przyciski „Wkrótce” (`.soon` w `app/ui`): funkcje z planu pokazane w miejscu, gdzie będą, z numerem wersji.
- Skin AI: `app/core/skin.js` wysyła skin przez Minecraft Services API tylko dla konta Microsoft.
- Myślenie: Ollama, Claude API, API zgodne z OpenAI albo aplikacja Claude przez folder-most (`~/CraftmateBridge`,
  umiejętność `most-bota-minecraft`).
