# Plan: Craftmate 3.3 – Optymalizacja

**Status: wydane w 3.3.0** – optymalizacja od jasdeverp (PR #9) + naprawy przetrwania z testu na prawdziwej grze.

**Status:** następna (potwierdzona). Kolejność może się zmienić, cel nie.
**Zasada:** najpierw zmierzyć, potem przyspieszyć. Bez zmian w zachowaniu bota – ten sam bot, tylko lżejszy.
Każda zmiana ma test, który pokazuje „przed / po”.

## 1. Pomiary (bez tego nie ruszamy reszty)
- **Profiler w jądrze** (`U.prof`): ile ms na sekundę zjada każdy moduł – mózg (tick co 200 ms), instynkty i walka
  (`physicsTick`, 20×/s), ruch, model świata (migawki, ślady, skan budowli), most (co 200 ms), zapis pamięci.
- Wynik w Alfa → „Wydajność” (tabelka + najgorsze 5 s) i w `pamiec/wydajnosc.json`; zgłoszenie błędu dołącza go samo.
- Test wydajności w `test/` (sztuczny świat 64×64, 1000 ticków) – CI pokazuje czas i pilnuje, żeby nie rósł.

## 2. Gorące miejsca do odchudzenia (podejrzane – potwierdzi pomiar)
- **Cztery osobne `physicsTick`** (core ×3, instynkty, ruch, walka) → jeden wspólny tick z kolejnością:
  odruch → walka → ruch. Mniej wywołań i brak kolizji między modułami.
- **`findBlocks` z funkcją** (`matching: (b) => …`) czyta każdy blok w promieniu → podmiana na listy id
  (szybka ścieżka Mineflayera) + filtr dopiero na znalezionych. Dotyczy: farma, krzaki jagód, dzwony wiosek, źródła wody.
- **Skan budowli co 20 s** → tylko gdy bot przeszedł >16 bloków albo coś postawiono/zniszczono w pobliżu.
- **Migawki i ślady świata** – rzadziej, gdy bot stoi; zapis różnic zamiast całości.
- **Most i mózg co 200 ms** → czekanie na zdarzenie (plik w skrzynce, nowe zadanie), z zapasowym sprawdzeniem co 1 s.
- **Pamięć (`store`)** – zapis co 3 s tylko zmienionych plików (już częściowo) + mniejsze pliki (rotacja dziennika decyzji).

## 3. Aplikacja i podgląd
- Status do okna co 2 s → tylko gdy coś się zmieniło.
- Mapa w podglądzie: rysowanie w osobnym wątku (worker), pamięć podręczna kafelków terenu.
- Szybszy start: leniwe ładowanie zakładek i modułów, których nie widać.
- Mniejsza aplikacja: przycięcie nieużywanych plików z `node_modules` (lista w `build/trim.js`).

## 4. Cel liczbowy (sprawdzany testem)
| Co | Teraz | Cel 3.3 |
|---|---|---|
| CPU bota w spoczynku | do zmierzenia | −40% |
| Czas jednego ticku mózgu | do zmierzenia | < 2 ms |
| Start aplikacji do okna | do zmierzenia | < 1,5 s |
| Rozmiar .dmg | do zmierzenia | −15% |

## 5. Porządki po zmianie nazwy (3.2.1 → 4.0)
- 3.2.1: aplikacja przenosi się sama na **Craftmate** (ustawienia, folder `~/CraftmateBridge`, pamięć `pamiec/`),
  stara nazwa folderu zostaje jako skrót.
- Od 3.5.0 wydania mają już tylko pliki Craftmate (bez kopii pod starą nazwą).

## Poza 3.3 (świadomie)
Nowe umiejętności bota, nowe zakładki, Windows – to 3.4+ (patrz PLAN-4.0.md).
