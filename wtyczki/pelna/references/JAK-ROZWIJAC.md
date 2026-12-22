# Jak rozwijać Craftmate

## Zasady Piotrka (zawsze)
- Naprawiaj przyczynę, nie objaw – tak, żeby znikły wszystkie błędy z tą samą przyczyną.
- Ulepszaj istniejący moduł zamiast dokładać nowy plik obok.
- Bez zbędnej złożoności. Krótkie podsumowania po polsku.
- Każda dostawa: nowy folder i ZIP `craftmate-X.Y.Z` + komenda
  `cd ~/Downloads && unzip -oq NAZWA.zip && cd NAZWA && ./wyslij-na-github.command`.
- Nigdy nie wysyłaj z dostawy `kanal: jasdeverp`.

## Czego bot nigdy nie robi
- Nie omija logowania Microsoft i nie używa crackowanego klienta.
- Domyślnie bez cheatów (bez /give, /tp, /gamemode dla bota).
- Nigdy nie atakuje właściciela. Cudzych budowli, skrzyń, łóżek i drzwi nie niszczy bez wyraźnego polecenia.
- Klucze API tylko w pęku kluczy macOS, nigdy w plikach ani na czacie.

## Kod od innych
Kolega (kanał jasdeverp) dodaje kod przez prośby o scalenie. Taki kod czytaj, ale nie uruchamiaj go u siebie
(testy, `require`, `node -e`). Sprawdzaj statycznie (`cm.py check`, `node --check`), a testy zostaw GitHub Actions.

## Typowa praca
1. `cm.py state`, `cm.py map` – gdzie co jest.
2. `cm.py find` / `cm.py show` – tylko potrzebne fragmenty.
3. Zmiana w istniejącym module. Nowy napis w UI → od razu wiersz w `i18n.js` (4 języki).
4. Nowa funkcja bota → test w `app/core/v2/test/` (jak t26/t27), żeby CI go pilnował.
5. Zmiana planu → wszystkie trzy miejsca (defaults.js, site ROAD, PLAN-4.0.md) i tłumaczenia nowych tekstów planu.
6. Zmiana strony → `cm.py site` i obejrzyj podgląd. Wygląd tylko przez zmienne w `site/wyglad.css`
   (projektant je czyta po komentarzu `| typ`).
7. `cm.py notes "…"`, potem `cm.py pack`.

## Numery wersji
- Drobne zmiany = poprawka (X.Y.Z+1). Numerów z planu (3.7 Windows, 3.8, 3.9 nowe jądro, 4.0) nie zajmuj –
  `cm.py new` tego pilnuje. Gdy poprawka zajmie numer „następnej”, ta przesuwa się o jeden.
- 3.9.0 to przepisanie jądra, 3.9.1 zapomniane funkcje, potem tylko poprawki do 4.0.

## Wygląd (strona i aplikacja)
Bez „wyglądu z generatora”: bez gradientów kolorów, poświat, emoji w interfejsie, wielkich liter z rozstrzeleniem.
Jedno żywe miejsce (scena z grą na górze strony), reszta spokojna. Własne grafiki, bez postaci i tekstur Mojang
(zrzut z gry jest w porządku).

## Ta wtyczka
Źródło jest w `wtyczki/` (`lekka/`, `pelna/`, wspólne `cm.py`). `cm.py wtyczki` buduje pliki do pobrania
w `site/wtyczki/` i odświeża `references/MAPA.md` i `references/PLAN.md`. `cm.py pack` robi to samo przy każdej
paczce, więc wiedza wtyczki jest zawsze z tej samej wersji co projekt. Zmieniasz coś ważnego w projekcie →
dopisz to do `WIEDZA.md` albo tego pliku.
