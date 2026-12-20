# Craftmate

**Strona i pobieranie: https://piotrekkulik2014-byte.github.io/craftmate/** · [Regulamin](https://piotrekkulik2014-byte.github.io/craftmate/regulamin.html) · [Polityka prywatności](https://piotrekkulik2014-byte.github.io/craftmate/prywatnosc.html)

Myślący bot-gracz do Minecrafta (Java, testowany na 26.1.2) jako aplikacja na Maca.
Następca wcześniejszego projektu (mod + skrypty): ten sam mózg v2, ale zamiast moda i skryptów `.bat` jest jedna aplikacja,
która wchodzi na dowolny serwer albo świat LAN.

## Jak działa
- **Ciało i jeden mózg (rdzeń v2)**: instynkt → zadania (stos: nowe polecenie na górze, przerwane wracają same) → rutyna.
  Jedna bramka zabezpieczeń: bot sam nie niszczy budowli, nie kopie dziur ani pod siebie, nie atakuje graczy;
  zgody daje tylko właściciel. Każda czynność sprawdza efekt w świecie.
- **Model świata**: zapamiętane chunki, dziennik zmian (kto, kiedy, po co), budowle z drzwiami i pokojami,
  łóżka, skrzynie z zawartością, piece, miejsca, szlaki – osobno dla każdego serwera.
- **Umie sam**: chodzić za Tobą, budować dom z jednego drewna, łóżko, farmę pszenicy, kopać schody w dół,
  zbierać drewno, jeść, spać, walczyć, wracać po rzeczy po śmierci, odkładać do skrzyni, sprzątać bloki robocze,
  uczyć się faktów, makr i wzorów budowli, rysować mapy PNG, robić autotest. Bez zadań robi coś pożytecznego.
- **Myślenie** (rozmowa, nietypowe prośby, porażki): Claude z aplikacji Claude przez folder-most (`cb.py`,
  umiejętność `most-bota-minecraft`) albo wbudowany myśliciel z Ollamą / Claude API / API zgodnym z OpenAI –
  te same plany z prostych czynności, ten sam model świata. Model zapasowy, poziom myślenia, własne instrukcje,
  notatka sesji.
- **Czat**: bot reaguje na imię i przezwiska w dowolnym miejscu zdania, `!` i szept `/msg`; właściciel może pisać
  bez imienia. Może odpowiadać szeptem (bez spamu na czacie). Jeden głos, kolejka 1 wiadomość / 1,8 s.
- **Aplikacja**: kreator, panel (co robi, dla kogo, kolejka, pamięć świata, mapa, autotest), lista zadań,
  automatyczne dołączanie, świat LAN (sam znajduje port), konto offline lub Microsoft.
- **Drużyna (3.5)**: kilka botów w jednej aplikacji – „razem” (pomaga głównemu) albo „osobno”, takie same albo
  osobne ustawienia; do wszystkich naraz „wszyscy …”. Boty Craftmate innych graczy rozpoznają się jako kumple.
- **Aktualizacje-poprawki**: wydanie ma mały `poprawka.json` (sam kod); aplikacja pobiera tylko go i przeładowuje
  się bez reinstalacji. Pełna wersja tylko przy nowych bibliotekach.
- **Tryb dewelopera**: kod aplikacji w `~/CraftmateBridge/kod` – Claude może go poprawiać w locie; zepsuty kod
  się nie uruchomi, aplikacja wraca do działającego.

## Pobieranie
Zakładka **[Releases](../../releases)** → `Craftmate-mac-arm64.zip`, potem w Terminalu:
```bash
cd ~/Downloads/"Craftmate-darwin-arm64"
xattr -cr .
./Zainstaluj.command
```

## Polecenia w grze (bot rozumie je sam)
chodź · czekaj · stop · rób swoje · przyjdź · co robisz · gdzie jesteś · co masz · pomoc · tu jest baza ·
wracaj do bazy · zapamiętaj miejsce X · idź do X · tu jest twoje łóżko · to moje łóżko · to mój dom · jakie pokoje ·
co się zmieniło · zbierz drewno 32 ze świerku · jedz · śpij · zbuduj duży dom · popraw dom · zrób łóżko ·
kop schody w dół 10 · usuń bloki robocze · zrób farmę · zbierz pszenicę · odłóż rzeczy do skrzyni ·
pokaż mapę · test · dodaj do listy: X · lista · zapamiętaj, że … · naucz się X: a; b · zbuduj X (wzór) · tak/nie.
Wszystko inne pisz normalnie – pomyśli model.

## Zgłoszenia, schematy i wtyczki

W zakładce **[Issues](../../issues/new/choose)** są formularze dla każdego: 🐞 błąd, 💡 pomysł, 🏠 schemat budowli (`.json`), 🧩 wtyczka (`.zip` z `.js` albo kod w bloku). Pliki przeciąga się do formularza. Automat (`build/sprawdz-zgloszenie.js`) czyta załączniki i odpisuje komentarzem:
- schemat – czy bot umie go postawić (format, bloki z 26.1, stany, rozmiar, materiały),
- wtyczka – składnia, budowa i ostrzeżenia (sieć, programy, usuwanie plików) – **niczego nie uruchamia**,
- błąd – czy jest nowsza wersja i ostatnie błędy z dziennika `bot-log.txt`.

Schemat pobrany ze zgłoszenia: wrzuć do `~/CraftmateBridge/schematy` i w grze napisz „zbuduj NAZWA”. W aplikacji: **Aplikacja → Zgłoszenia na GitHubie**.

## Współpracownicy (kanały)

Kolega **nie ma dostępu** do repozytorium. Ma własny kanał (`jasdeverp`): jego skrypt robi kopię (fork) i prośbę o zmiany do gałęzi `jasdeverp`, a automat (`.github/workflows/kanal-kolegi.yml`) wlewa ją tylko wtedy, gdy zmienione są wyłącznie pliki `app/…` i `WYDANIE.txt`, po czym GitHub robi wydanie testowe `jasdeverp-v1.x` na tej samej stronie Releases. Main, wydania v2.x i pliki budowania zmienia tylko właściciel. Instrukcja dla kolegi (też do wklejenia do ChatGPT): [DLA-KOLEGI.md](DLA-KOLEGI.md).

## Dla programisty
```bash
npm ci
npm test            # testy na sucho (udawany świat, bez serwera)
npm start           # aplikacja (Electron)
npm run bot         # sam bot bez okna (config.json)
npm run pack:mac    # Craftmate.app (Apple Silicon)
npm run patch       # dist/poprawka.json
```
Struktura: `app/main.js` + `app/shell/` (powłoka: ustawienia, okno, wybór kodu, aktualizacje) ·
`app/core/` (sterownik, myśliciel, most, modele) · `app/core/v2/lib` (rdzeń bota) · `app/core/v2/plugins` (wtyczki) · `app/ui` (okno).

Licencja: MIT.

> Craftmate nie jest oficjalnym produktem Minecraft. Nie jest zatwierdzony przez Mojang ani Microsoft ani z nimi powiązany.
