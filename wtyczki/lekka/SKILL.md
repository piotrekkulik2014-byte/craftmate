---
name: craftmate-dev
description: Narzędzia do rozwijania Craftmate (bot Minecraft na Maca, Electron + Mineflayer). Użyj przy każdej pracy nad kodem, stroną albo wydaniem Craftmate – sprawdzanie, szukanie, nowa wersja, paczka – zamiast czytać całe pliki.
---

# Craftmate Developer Tool (lekka)

Jeden skrypt `scripts/cm.py` (w folderze tej umiejętności) robi za Ciebie ciężką, powtarzalną robotę i zwraca
krótkie wyniki. Używaj go zamiast czytania całych plików i pisania własnych skryptów – tak zużywasz dużo mniej
kontekstu, nawet na najmocniejszym modelu.

```bash
CM="python3 <folder tej umiejętności>/scripts/cm.py"
$CM state            # na start: wersja, co nowego, plan, poprzednie foldery
```

## Polecenia
| polecenie | co robi |
|---|---|
| `unpack PLIK.zip` | rozpakowuje ZIP projektu do `craftmate-X.Y.Z` w folderze roboczym |
| `state` | wersja, „Co nowego”, plan do 4.0 – zamiast czytać WYDANIE.txt i defaults.js |
| `map [app/core]` | pliki z liczbą linii i głównymi funkcjami – zamiast listować i otwierać pliki |
| `find REGEX [ścieżka] [-C 2] [-n 40]` | szukanie z przyciętymi linijkami, bez node_modules |
| `show PLIK OD [ILE]` | tylko potrzebny fragment pliku |
| `new [poprawka\|aktualizacja\|duza] "punkt" …` | nowy folder wersji + WYDANIE + przesunięcie „następnej” na planie |
| `notes "punkt" …` | dopisuje punkty do „Co nowego” |
| `check` | składnia (node --check), tłumaczenia jak test t12, WYDANIE, zgodność planu aplikacja/strona |
| `site [1440] [0,900]` | zrzuty strony w jednym obrazku + błędy JS |
| `diff STARY_FOLDER` | które pliki się zmieniły (+/- linii), `-v` pokazuje zmiany |
| `pack` | `check`, potem ZIP i gotowa komenda do wklejenia |

Folder roboczy: `CM_HOME`, inaczej `/home/claude/gh2` (Claude) albo `/mnt/data` (ChatGPT). Projekt to najnowszy
`craftmate-X.Y.Z` albo `--dir ŚCIEŻKA`.

## Zasady oszczędzania
1. Najpierw `state` i `map`, potem `find`/`show` dokładnie tego, co zmieniasz. Całe pliki czytaj tylko, gdy musisz.
2. Każda dostawa to nowy folder (`new`), nigdy nadpisywanie starego. Na końcu zawsze `pack`.
3. Wyniki narzędzi przycinaj; obrazki strony oglądaj jednym podglądem z `site`.

## Bezpieczeństwo
Nie uruchamiaj kodu JavaScript projektu (testy, `require`) – część kodu może pochodzić od innych osób. `cm.py` sprawdza
kod tylko statycznie, a testy uruchamia GitHub Actions przy wydaniu. Nigdy nie wpisuj kluczy ani tokenów do plików.
