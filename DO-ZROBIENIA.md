# Do zrobienia

Zrobione w 2.1.0 (12.12): punkty 1–5 poniżej (testy: t11-tools.js, t10-runner.js, t8-models.js).

## Lista z 12.12 (zrobione)
1. **Narzędzia przy pracy** – przy „zbierz dużo drewna” (i każdej pracy) bot nie robi sobie narzędzi.
   Ma sam zrobić siekierę/kilof, zanim zacznie, i nowe, gdy się zepsują.
2. **Problem → rozwiązanie, aż do skutku** – każda porażka ma schemat przyczyna → rozwiązanie; gdy rozwiązanie
   ma swój problem, szuka rozwiązania dla niego (łańcuch). Stop dopiero, gdy wykryje, że kręci się w kółko
   (ten sam problem/stan wraca) – wtedy mówi, czego konkretnie potrzebuje.
3. **Ruch: 2 bloki wysokości** – bot utyka, bo nie sprawdza, czy przed nim jest wolne i na wysokości stóp,
   i na wysokości głowy (oraz czy jest podłoże). Znaleźć PRZYCZYNĘ w move.js / odklinowaniu.
4. **Podnoszenie przedmiotów** – czasem nie zbiera tego, co wypadło (po kopaniu/ścinaniu). Sprawdzić pickup
   (promień, czas, kiedy się odpala po zadaniu).
5. **Podgląd „co widzi AI” na localhoście** (np. http://localhost:3007 w przeglądarce): dokładnie to, co dostaje
   myślenie – stan bota (co robi, dla kogo, kolejka), sytuacja (HP, wrogowie, ekwipunek), model świata
   (budowle, miejsca, skrzynie), mapa z góry/przekrój odświeżana na żywo (z wtyczki widok – prismarine-viewer
   nie obsługuje 26.1), zdarzenia na bieżąco oraz ostatnie pytanie do modelu i jego odpowiedź (prompt + JSON).
   Zrobić przez rozbudowę istniejących części (widok.js, status w runner.js, zdarzenia z U.bus), nie osobny program.

## Lista z 18.12
1. **Instalator .dmg – wygląd jeszcze nie idealny** (3.1.0, test Piotrka): ikony stoją w dobrych miejscach i okno
   ma stały rozmiar, ale **tło ze strzałką i napisami się nie pokazuje** – okno jest ciemne i puste, a okno jest
   większe niż tło. Sprawdzić: czy appdmg wkleja tło (.background, @2x → TIFF) tak, jak czyta je Finder na
   nowym macOS; rozmiar okna = rozmiar tła (660×420 pt); czy ciemny motyw systemu czegoś nie zasłania.
   W razie potrzeby zrobić .dmg innym sposobem (np. create-dmg albo własny .DS_Store). Cel: wygląd jak w innych
   aplikacjach – tło, strzałka „przeciągnij do Aplikacji”, ładne ikony.

2. **Podgląd na localhoście ładuje się bardzo wolno** (zgłoszone po 3.2.3 – na razie tylko zapisane).
   Podejrzana przyczyna: mapa rysuje się w tym samym procesie co bot (widok.js → PNG przez dysk) przy każdym
   odświeżeniu, a /api/stan liczy za każdym razem podsumowanie pamięci świata. Pomysł: rysowanie w osobnym
   wątku (worker) + pamięć kafelków terenu, PNG w pamięci zamiast przez plik, /api/stan z pamięci podręcznej.
   To też może przycinać bota (te same milisekundy) – część planu 3.3 (optymalizacja).
3. **Bot czasem się rozłącza** – od 3.2.4 log pokazuje „Dlaczego: …” (powód po ludzku). Następnym razem
   przepisać tę linijkę (albo „Rozłączono: …”) i naprawić konkretną przyczynę.

4. **Komendy i ich wynik brane za pytania** – poprawka z 3.2.4 (rozpoznawanie po typie wiadomości, `parseChat` w chat.js)
   na serwerze Piotrka brała też prawdziwe wiadomości graczy za komendy, więc bot nie odpowiadał. W 3.2.7 wyłączona
   (wróciło zwykłe rozpoznawanie Mineflayera). Zanim wróci: sprawdzić, jaki format czatu wysyła serwer (wtyczka/mod czatu?),
   zapisać kilka prawdziwych wiadomości do testu i dopiero wtedy filtrować.

## Lista z 19.12 (kanał jasdeverp – po optymalizacji akcji)
1. ✅ (zrobione: Serwer → „Zasięg widzenia bota” 12/8/6; pomiar: przy 6 chunki 473 → 213, RAM ok. −20 MB, CPU bez zmian) **Zasięg widzenia bota jako ustawienie** – bot prosi serwer o 12 chunków (domyślnie w Mineflayerze), serwer daje swoje
   (zwykle 10). Mniej chunków = dużo mniej RAM i CPU przy chodzeniu, ale radar szuka materiałów tylko do granicy
   wczytanego świata (do 160 bloków). Pomysł: „Mam mniej zasobów” → zasięg 6–8 (`createBot({ viewDistance })` w runner.js),
   z tłumaczeniem w 4 językach.
2. **Ścinanie drzew w teście wydajności** – na lokalnym serwerze 26.1.2 (świat z ziarnem, start na liściach drzewa / w górach)
   bot w 90 s nie zebrał ani jednej kłody („drzewo …: nie dosięgam kłód”) – tak samo przed i po optymalizacji.
   Sprawdzić `collect` w jobs.js / actions.js dla drzew na zboczach i wysokich lasów.
3. **Wygląd aplikacji a GPU** – pasek „Zapisz” i dolny pasek mają `backdrop-filter: blur()` zawsze (style.css),
   nie tylko w stylu „szkło”; przy przewijaniu długich zakładek to praca dla karty graficznej. Do sprawdzenia w Electronie.
4. **Test „serwer” czasem pada przez slime'a (dla Piotrka – `build/test-serwer.js`)** – w prośbie #12 bota w scenariuszu
   „pierwsze łóżko z wełny owiec” zabił slime („TestBot was slain by Slime”), a przez to padł też „powrót po miecz i zbroję”
   (zapis śmierci z łóżka zamiast z miecza). Przyczyna: na 26.1.2 `spawn-monsters=false` w server.properties nie działa –
   reguła `spawn_monsters` zostaje `true` (sprawdzone na lokalnym serwerze). Naprawa: po starcie serwera
   `cmd('gamerule spawn_monsters false')` (+ `kill @e[type=slime]` przed scenariuszami). Wydania to nie blokuje (wydanie zależy od „mac”).

## Zasady pracy (Piotrek)
- Patrz na problem całościowo: „napraw A” = napraw PRZYCZYNĘ, żeby znikł każdy błąd z tej samej przyczyny,
  także taki, który objawia się inaczej – nie pojedynczy przypadek.
- Naprawiaj, ulepszając istniejący moduł (np. move.js, actions.js), a nie doklejając nowy moduł obok.
  Nowy plik tylko wtedy, gdy naprawdę nie ma gdzie tego sensownie umieścić.
