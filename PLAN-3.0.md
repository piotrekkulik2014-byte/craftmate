# Plan: Craftmate 3.0.0 – nowe jądro

## Numeracja wersji (zasada Piotrka)
- **X.0.0** – duża aktualizacja: zmiana jądra albo sposobu działania (następna: **3.0.0**)
- **X.Y.0** – wersja z nowymi funkcjami albo mocno ulepszonymi starymi (2.6.0, 2.7.0, …)
- **X.Y.Z** – wersja poprawkowa, same błędy (2.5.1, 2.5.2, …)
- Numer nadaje GitHub sam przy wysyłce: w `WYDANIE.txt` jest tylko rodzaj (`poprawka` / `aktualizacja` / `duza`), a GitHub podbija ostatnie wydanie. Nazwy zipów są robocze; to, co naprawdę jest na GitHubie, widać po tagach.

## Droga do 3.0.0
Około 5 wersji funkcyjnych: **2.6 → 2.7 → 2.8 → 2.9 → 3.0.0**. Jeśli będzie trzeba, dochodzą kolejne 2.x (2.10, …), zanim nowe jądro będzie gotowe.
Każda wersja 2.x dokłada 1–2 kawałki przyszłego jądra, za przełącznikiem w zakładce „Alfa”. W 3.0 nie ma skoku w ciemno, tylko złożenie sprawdzonych części.

| Wersja | Kawałek nowego jądra (przygotowanie) | Status |
|---|---|---|
| 2.5 | algorytmy wersjonowane (Alfa), niebezpieczne bloki z kosztem, zdjęcia oczami bota, porządek po pathfinderze | ✅ |
| 2.6 | **Przetrwanie i porządek**: schronienie na noc, mądry powrót po rzeczy, instynkt upadku, „najpierw zniszcz, potem idź”, pamięć świata po odcisku (nie po adresie), strefy miast/wsi, kreatywny bez odruchów, domy symetryczne i bez dziur, budowa „najbliższy blok” | ✅ |
| 2.7 | **Percepcja**: dźwięki z serwera (syk creepera, wybuchy, strzały, potwory za ścianą), źródło obrażeń przy każdym trafieniu; **test na prawdziwym serwerze w GitHub Actions**; meldunki „słyszę / zaczynam / jak idzie / gotowe” | ✅ |
| 2.8 | **Bloki ze stanem** (schody, półbloki, szyby, drzwi, zapadnie z kierunkiem) + format schematu → początek „mistrza budowy” (palety, dachy, symetria) + **dom wykopany w skale** | ✅ 2.8.0 |
| 2.9 | **Planer celów** (GOAP, każda porażka = brakujący warunek) + **kanały akcji** (nogi, ręce, głowa, czat osobno) | ✅ 2.9.0 (Alfa) |
| 3.0.0 | **Nowe jądro domyślnie**: planer celów + kanały akcji + trasy jądra 3.0; walka z zasadami broni i obroną przed graczami, mapa wiedzy, miejsca głosem, lekcje | ✅ 3.0.0 |

## Błędy łatwe (naprawialne w 2.x)
- Drzwi poza zasięgiem ręki (bot odbiegł sprintem): wrócić i zamknąć.
- ✅ **Syk creepera:** indeks dźwięku jest rozpoznawany z pakietu, a zapłon także po nazwanych metadanych. Test na serwerze uruchamia naturalny zapłon creepera.
- Małe modele (Ollama) czasem nie dają poprawnego JSON-a: lepsza naprawa odpowiedzi.
- Szept: nie każdy serwer ma `/msg` (bywa `/tell`, `/w`), więc dobierać komendę.
- Świat LAN wpuszcza tylko konta Minecraft; jasny komunikat już jest, ewentualnie instrukcja moda.
- Podnoszenie: zbierać dane z dziennika „zostało N” i poprawiać konkretne przypadki.
- Strategia „po rzeczy po śmierci” i nowe style domów: niesprawdzone w prawdziwej grze, wymagają testów. *(13.12: style działają – postawił 2 domy; odbiór rzeczy po śmierci NIE działa, patrz niżej.)*
- ✅ (2.6.0) **[13.12] Najpierw niszcz, potem idź.** Bot wchodzi w krzak (jagody itp.), a dopiero potem go niszczy. Przed KAŻDYM krokiem: sprawdzić bloki na drodze (nogi + głowa następnego pola); niebezpieczny i łatwy do zniszczenia → zniszczyć w ułamku sekundy, potwierdzić, że zniknął, dopiero wtedy wejść. Po cichu, bez komunikatu.
- ✅ (2.6.0) **[13.12] Blok na wysokości głowy po skosie blokuje przejście.** Przejście po przekątnej, gdy na skosie na wysokości głowy jest blok: bot staje. Uwzględnić w ruchu (obejść albo zniszczyć ten blok).
- ✅ (2.6.0) **[13.12] Sprzątanie bez bałaganu.** Bot postawił nowy „fundament” (rusztowanie), żeby zniszczyć stare bloki, i zostawił więcej bałaganu niż było. Niszczenie wysoko: najpierw sięgnąć z ziemi/skosu, rusztowanie tylko gdy trzeba i zawsze usunąć po sobie (bloki tymczasowe).
- ✅ (2.6.0) **[13.12] Instynkt: upadek przed niszczeniem.** Zanim zniszczy blok pod sobą / zejdzie z wysokości: policzyć wysokość spadku, obrażenia (wysokość − 3 = tyle pół-serduszek, minus ochrona butów), porównać z HP; za dużo → zejść inaczej (schodki, woda, filar w dół).
- ✅ (2.6.0) **[13.12] Zawieszenie → szybkie zdjęcie i analiza.** Gdy bot stoi w miejscu dłużej niż kilka sekund przy zadaniu ruchu: zrobić zdjęcie oczami (eye) + sprawdzić bloki wokół, ustalić, który blok blokuje drogę, i go zniszczyć (z zasadami ochrony budowli).

- ✅ (2.6.0) Po zmianie adresu serwera bot „zapominał” domy i bloki robocze (pamięć była przypisana do adresu) → teraz do odcisku świata.
- ✅ (2.6.0) Pętla śmierci w nocy (ginął co 20–30 s bez niczego) → noc + brak broni i zbroi = schronienie; po rzeczy tylko, gdy są warte ryzyka.
- ✅ (2.6.0) Krzywe okna (parzyste wymiary = brak środka) → prostokąty o nieparzystych bokach, okna lustrzanie.
- ✅ (2.6.0) Narzędzie do skali pracy (rozbiórka/sprzątanie/wycinka ≥ 6 bloków → siekiera/kilof od razu, przy dużej pracy kamienna).
- (2.5.6, do sprawdzenia w grze) **Wolne kopanie (~5× dłużej):** mineflayer uznawał blok za wykopany, zanim serwer go zniszczył. Teraz czeka na potwierdzenie serwera i zapisuje w dzienniku „kopanie wolne: … w ręce …, na ziemi …”. Jeśli dalej wolno – z tych wpisów będzie widać przyczynę (np. serwer nie widzi narzędzia w ręce).
- Podnoszenie: przedmioty nie do dojścia pomijane przez 3 min (wcześniej co 20 s ta sama próba).

- ✅ (2.6.1) **[13.12] Pomijane bloki przy szybkim budowaniu.** To nie wina rusztowań: bot czasem stawia za szybko i jakiś blok „przepada” (serwer go nie postawił, a bot uznał, że stoi – tak jak było z kopaniem). Nie zwalniać budowy, tylko: każdy postawiony blok potwierdzony przez serwer (czekać na aktualizację bloku, nie wierzyć sobie), po każdej warstwie/ścianie szybkie sprawdzenie i dołożenie brakujących, zanim pójdzie wyżej.

- ✅ (2.6.1) Dom na kupie ziemi w innym domu → miejsce tylko na naturalnym gruncie pod gołym niebem, z odstępem od domów.
- ✅ (2.6.1) Kreatywny: lot zamiast chodzenia; z komendami /setblock i /fill (także w planach AI).

## Błędy ciężkie (do usunięcia dopiero nowym jądrem)
1. **Jedno ciało = jedna rzecz naraz.** Odruch przerywa zadanie, zadanie to jedna długa funkcja. Nie da się jeść w biegu ani trzymać tarczy przy budowaniu. *3.0: kanały akcji + harmonogram (utility AI / drzewo zachowań).*
2. **Problem → rozwiązanie tylko w wybranych miejscach** (materiały, narzędzia, jedzenie). Inne porażki (brak drogi, ciemno, pełny ekwipunek, za dużo wrogów) obsługują osobne łatki. *3.0: ogólny planer celów: każda porażka to brakujący warunek z własnym rozwiązaniem.*
3. **Ruch oparty na cudzym pathfinderze z łatkami** (drzwi, koszty niebezpieczeństwa, rusztowania, zakazy wejścia). *3.0: własna warstwa ruchu z jednym modelem kosztów i ponownym planowaniem w biegu.*
4. **Kto postawił blok – zgadywane po odległości gracza.** Stąd pomyłki: cudze bloki brane za własne i odwrotnie. *3.0: model świata ze zdarzeniami (pakiety: machnięcie ręką, trzymany blok, dźwięk stawiania).*
5. **Budowanie z ręcznie pisanych planów bez stanów bloków.** Brak schodów i półbloków, więc ograniczone piękno. *3.0: silnik schematów + biblioteka stylów + kolejność stawiania wg podparcia + sprawdzanie zdjęciami.*
6. **Walka na heurystykach co tick – bot nadal często ginie.** [13.12] Nie umie odzyskać rzeczy po śmierci, a prawdziwy gracz wróciłby z pół serduszka, ale żywy. *3.0: bot jak prawdziwy, bardzo dobry gracz – przestudiować, jak gracze się poruszają (strafe, w-tap, skoki z krytykiem, dystans, tarcza), jak atakują (timing cooldownu, kombinacje), od czego i kiedy uciekają (próg życia, grupy, creepery, łucznicy), jak się leczą w walce (jedzenie w biegu, odwrót, filar), jak odzyskują rzeczy (przygotowanie, światło, zbroja, wejście i szybki odwrót). Przewidywanie ruchu potworów, pozycjonowanie, taktyka grupowa, mikstury.*
7. **Flagi algorytmów rozsiane po kodzie (`U.flag`).** *3.0: algorytmy jako wymienne moduły z wersjami (Alfa przełącza moduł, a nie pojedyncze `if`).*
8. **Testy tylko w udawanym świecie.** *3.0: stały test na prawdziwym serwerze przy każdym wydaniu.*

## Pomysły do 3.0 (zbierane na bieżąco)
- ✅ Pamięć długoterminowa „lekcji”: co się nie udało gdzie i dlaczego, żeby nie powtarzać.
- Kilka botów współpracujących (podział pracy).
- Tryb „mistrz budowy”: projekt → makieta (zdjęcia) → akceptacja właściciela → budowa.
- [13.12] **Farmy:** nauczyć kilku podstawowych farm (pszenica/marchew z wodą, trzcina, drzewa, kurczaki, prosta farma potworów/żelaza) – jako schematy + kolejność budowy + dbanie o okolicę.
- [13.12] **Mistrz budowy (3.0):** domy jak od prawdziwych budowniczych – symetria, prostokątna bryła, a charakter daje DACH (schody i półbloki na skosach, okap, kalenica). Biblioteka przykładowych budowli w różnych stylach (zdjęcia z internetu → opis proporcji i palety), palety bloków używane przez budowniczych (np. świerk + ciemny dąb + bruk + kamienne cegły; dąb + brzoza + andezyt…), detale: belki z kłód na narożnikach i nad oknami, ramy okien, fundament z innego materiału, kominy, ganek. Projekt sprawdzany kostką zdjęć przed i po budowie.
- [13.12] **Dom w skale / jaskini (2.8, mistrz budowy):** „wykop dom w skale” – znajdź zbocze albo jaskinię, sprawdź grubość skały (bez lawy i wody za ścianą), wyżłób prostokątny pokój (równa podłoga, sufit, wejście z drzwiami od zbocza), wykończ: ściany wyłożone deskami albo surowy kamień, okna w ścianie zbocza, światło wszędzie (zero spawnu), urobek do skrzyni; kilof dobrany do ilości pracy.
- ✅ [13.12] **Instynkt „etap gry”:** (3.0: „jak nam idzie”, podpowiedź raz dziennie, panel) bot zna liczbę dni w świecie i swój dobytek (zbroja, narzędzia, jedzenie, baza) → ocenia, czy jest „do przodu” czy „w tyle” względem typowego postępu, i sam podpowiada sobie, czym się zająć (np. dzień 5 bez żelaza → kopalnia; brak łóżka → łóżko przed nocą).
  Tempo z graczem: w tyle → coraz wyraźniej popędza i proponuje, co robić („jesteśmy w tyle – chodźmy po żelazo?”) i sam pracuje, żeby wyrównać/wyprzedzić; normalnie → wykonuje polecenia, a bez poleceń dba o okolicę; do przodu → „możemy odpocząć, ale jak chcesz, to lecimy dalej”.
- [13.12] Testy walki: Piotrek wyłączył spawn potworów na świecie testowym, bo bot ciągle ginął – walkę testować osobno, gdy będzie gotowa nowa wersja.

## Do 3.0 – aplikacja (zapisane 13.12)
- ✅ **Odświeżanie podglądu w przeglądarce** (localhost): ustawienie prędkości odświeżania (np. 0,5 s … 5 s, „wolno – mniej obciąża Maca”).
- ✅ **Polecany model lokalny**: po wybraniu „Lokalny (Ollama)” aplikacja rozpoznaje komputer (MacBook Air / MacBook Pro / Mac mini / Mac Studio, czip M1–M5, ilość RAM) i podpowiada model, który się zmieści i będzie płynny („Polecany dla Twojego Maca”), z przyciskiem „pobierz”. Na razie tylko Mac.
- ✅ **Polecana opcja** w kreatorze i w zakładce Model AI – oznaczona „(polecane)”: na kanale Piotrka **Aplikacja Claude**, na kanale Jasia **Aplikacja ChatGPT** (gdy powstanie).

- ✅ **Instalator .dmg dla nowych użytkowników**: w wydaniu plik `Craftmate-mac-arm64.dmg` – otwierasz, przeciągasz Craftmate do folderu Aplikacje i gotowe (zamiast zipa i komend w Terminalu). Budowany w GitHub Actions obok zipa (zip zostaje dla aktualizatora); na stronie wydania i w README „Pobierz Craftmate-mac-arm64.dmg”.

- ✅ **„Mapa” dla Ollamy (tylko dla Ollamy):** (3.0: też zdjęcia słowami) aplikacja = frontend, logika i funkcje = backend, model językowy = bot. Claude i ChatGPT same dobrze rozumieją funkcje, stan i dane, a mały lokalny model (Ollama) gubi się i robi anomalie. Dla Ollamy osobny pakiet instrukcji, tylko gdy wybrany jest dostawca `ollama`:
  - krótka, stała „mapa”: lista umiejętności z jednym przykładem użycia każdej, co zwraca każda czynność, typowe błędy i co wtedy zrobić;
  - stan gry podany jako krótki tekst w stałym układzie (pozycja, życie, głód, ekwipunek, najbliższe budowle/skrzynie, cel zadania), bez długiego JSON-a;
  - 3–5 gotowych przykładów „sytuacja → poprawna odpowiedź JSON” (few-shot) i ścisły schemat odpowiedzi; zła odpowiedź → jedna poprawka z podpowiedzią, co było nie tak;
  - zdjęcia (kostka, widok z góry): większość modeli Ollamy ich nie widzi → zamiast obrazka opis słowny (co jest wokół, gdzie dziury, czego brakuje); obrazek tylko dla modeli z widzeniem (np. gemma3, llava, qwen-vl);
  - mniejszy kontekst: tylko to, co potrzebne do bieżącego kroku.
  - **wbudowane narzędzia Ollamy (tool calling):** modele, które to umieją (np. Qwen 3, Llama 3.1, nowsze Gemma), dostają umiejętności (`craft`, `goto`, `dig`…) jako prawdziwe narzędzia z opisem parametrów, a nie tekst do przeczytania – dużo pewniej trafiają (np. u Jasia Ollama nie skraftowała, bo nie powiązała prośby z `craft`); dla modeli bez narzędzi zostaje „mapa” tekstowa;
  - **proste polecenia bez modelu:** „zrób kilof”, „zbierz drewno”, „chodź” bot rozpoznaje sam i wykonuje od razu; model tylko do rzeczy, których bot nie zna – mniej miejsc, gdzie słaby model może się pomylić.

## Kanał Jasia (jasdeverp) – zadania dla niego
- **Aplikacja ChatGPT jako myślenie bota**: ChatGPT ma przeanalizować, jak działa „Aplikacja Claude” (folder-most `~/CraftmateBridge`, skrypt `most.py`, pętla czekaj → odpowiedz, kod w `app/core/bridge.js` i `app/core/bridge/`) i zrobić odpowiednik dla aplikacji ChatGPT na Maca (ChatGPT Desktop) – jeśli ChatGPT Desktop umie czytać/pisać pliki albo uruchamiać polecenia w pętli. Najpierw sprawdzić, czy to w ogóle możliwe; jeśli nie – napisać dlaczego i co by było potrzebne.
- Tryb ChatGPT (Codex) był na kanale Jasia; w 2.9.0 (main) usunięty – umiał tylko podgląd i czat, nie sterował botem.
- ✅ **Wydajność w akcjach (po 3.3.0)**: szybkie sprawdzanie bloków dla szukania drogi (szablony stanów, test porównuje z biblioteką), 15 ms szukania na tick, bez światła bloków w pamięci, migawki świata w tle. Wynik: CPU w ruchu/pracy/walce o połowę i więcej mniej, RAM −20–25%. Pomiar na lokalnym serwerze 26.1.2.
- ✅ **Mniejsza aplikacja**: `odchudz:mac` w package.json (po `build/trim.js`) usuwa z Electrona języki inne niż pl/en/de/es i SwiftShader – ZIP 108 → 91 MB. Dalej do decyzji: mniej wersji gry w minecraft-data (dziś 1.8–26.1, ~52 MB po rozpakowaniu).
- ✅ **Zasięg widzenia bota** (Serwer → 4–32 chunki albo „jak serwer”, zmiana w locie przez `bot.setSettings`, nigdy więcej niż serwer – 3.3.2): przy 6 RAM ok. −20 MB, CPU bez zmian.
- Numeracja: Jaś może przeskoczyć od razu na **3.0** (w WYDANIE.txt jednorazowo linijka `wersja: 3.0.0`), żeby numery kanałów szły równo z planem.

## Zebrane 13–14.12 (testy Piotrka) – do 3.0
**Zasada wykonania:** nie dokładać nowych modułów/plików – w miarę możliwości ulepszać istniejące skrypty (actions.js, combat.js, jobs.js, build.js, world.js…).
- ✅ **Kopanie „pulsami”:** bot czasem przestaje trzymać kopanie chwilę za wcześnie (jego wyliczony czas minął, a serwer jeszcze nie potwierdził zniszczenia), widzi, że blok dalej stoi, i zaczyna od nowa – kopie krótkimi pulsami, które się nawzajem zerują, więc blok niszczy się bardzo wolno. Naprawa u przyczyny: trzymać kopanie aż do potwierdzenia przez serwer (z bezpiecznym limitem), czas liczyć w tickach jak serwer (zaokrąglenie w górę + 1 tick zapasu), nigdy nie zaczynać kopania od nowa, gdy poprzednie jeszcze trwa.
- ✅ **Przepisy:** przy kilku wariantach (np. kamienna siekiera z bruku / blackstone'u / cobbled deepslate) wybierać ten, do którego brakuje najmniej, przy remisie najzwyklejszy materiał – a nie pierwszy z listy („potrzebuję blackstone'u”).
- ✅ **Mobilny radar:** gdy nie ma materiału w pobliżu, szukać coraz dalej (48 → 96 → 160 … do granicy wczytanego świata) i mówić, jak daleko szuka.
- ✅ **Pierwsze łóżko:** bot w dzień zdobywa trzy sztuki wełny jednego koloru i przygotowuje deski. Woli strzyżenie, a przy polowaniu zostawia co najmniej dwie owce. Stawia obie części łóżka i zapisuje położenie.
- ✅ **Przełącznik „Sadź drzewa po ścięciu”** w ustawieniach (domyślnie włączony).
- ✅ **Sprzątanie uczciwe:** (3.0: tylko bloki nadal takie, jakie postawił; status mówi co i gdzie; sprzątanie przy bazie do 48 bloków, nie w starej kopalni) usuwać tylko bloki, o których na pewno wie, że sam postawił; status zawsze zgodny z tym, co naprawdę robi (nie „rozwalam fundamenty”, gdy kopie ziemię w kopalni). Fundamenty: nadal zostają pojedyncze bloki – do domknięcia.
- ✅ **Broń:** zawsze nosi miecz i siekierę; na jednego wroga siekiera, chyba że wróg ma miecz → miecz; z samym kamieniem robi siekierę. Domyślnie ciosy krytyczne (skok + cios przy opadaniu).

- ✅ **Ucieczka z zamknięcia:** bot wykrywa zamknięcie także bez aktywnego zadania. Szuka krótkiego bocznego wyjścia, również przy podtopieniu, i omija chronione ściany. Na sucho może skorzystać ze schodów na powierzchnię.
- ✅ **Odzyskiwanie ekwipunku:** po odrodzeniu bot sprawdza, czego brakuje, wliczając założoną zbroję. Porównuje rzeczy podniesione z utraconymi i przerywa kolejne próby, gdy powrót jest zbyt ryzykowny.
- ✅ **Walka z grupą:** przewaga liczebna lub osaczenie przerywa atak. Bot wybiera drogę z dala od grupy, omija niebezpieczne bloki i zmienia trasę, gdy przeciwnik ją odcina. Gdy nie ma przejścia, broni się bez pogoni. Odwrót sprawdzamy na serwerze testowym z trzema zombie.
- ✅ **Obrona przed graczami** (właściciel nietykalny jak dotąd): pierwszy cios → na czacie do wszystkich „mógł to być przypadek, traktuję to jako przypadek”; kolejne → broni się; zabity jednym ciosem → prosi o zwrot rzeczy, a gdy gracz odmówi albo się śmieje → traktuje to jako atak. Na serwerach bez PvP / z zakazem – tylko odchodzi i ostrzega.
- ✅ **Myślenie w bezpiecznym miejscu:** gdy czeka na model, idzie w bezpieczne miejsce (jak nie zdąży – trudno); walka i obrona działają też w trakcie myślenia (kanały akcji).
- ✅ **Pełna mapa wiedzy bota:** więcej bloków, tabela mobów (ataki, zdrowie), tabela broni i narzędzi z danych gry (obrażenia, szybkość ataku, wytrzymałość, efekty) – np. kamienna siekiera bije tak mocno jak diamentowa (9), ale wolniej i krócej wytrzymuje.
- ✅ **Miejsca głosem:** (3.0: też „spal dom Janka” z „na pewno?”) „tu jest dom / kuźnia / dom kowala / dom Janka” – zapisane z wioską, w której stoi; szukanie: jedno takie miejsce na świecie → od razu, bez skanowania; inaczej wioska, w której jesteśmy → ~500 bloków wokół → gdy kilka gdzie indziej, pyta które (z nazwami wiosek). Polecenia na cudzych domach („spal dom Janka”) – z „na pewno?” i tylko tam, gdzie zasady serwera na to pozwalają.
