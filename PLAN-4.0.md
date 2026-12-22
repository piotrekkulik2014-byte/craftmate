# Plan: Craftmate 4.0.0 – własny silnik

## Zasada drogi 3.x → 4.0
Do 3.8 jądro 3.0 zostaje takie, jakie jest: wersje 3.x **ulepszają, przyspieszają i uczą** bota, a 3.8 to ostatnie
nowe funkcje. **3.9 przepisuje całe jądro od nowa** (optymalizacja, jak najmniej błędów, nowe funkcje). 3.9.1 to
zapomniane funkcje, a każde kolejne 3.9.x to już tylko poprawki przed 4.0.
Statusy: ✅ wydane · następna (potwierdzona) · plan (planowane – może się zmienić). Odliczanie widać w aplikacji (pasek „Do 4.0” w menu i zakładka Alfa).

| Wersja | Co | Status |
|---|---|---|
| 3.0 | Nowe jądro (planer celów, kanały akcji, trasy), walka i obrona, mapa wiedzy, miejsca głosem, lekcje | ✅ |
| 3.1 | **Bot uczy się w grze**: biblioteka umiejętności (udane plany → gotowe wzory dla modelu), lekcje z porażek, dziennik decyzji pod przyszły model; **Aplikacja 2.0**: motywy, ikony, animacje, nowe zakładki | ✅ |
| 3.2 | **Craftmate**: nowa nazwa (Claude to nazwa Anthropic), nowy wygląd, zakładki ułożone wg testu (quiz: 2/12 trafień → przebudowa), 8 motywów, języki PL/EN/DE/ES, nowy kreator | ✅ |
| 3.2.1 | Koniec starej nazwy (sama przenosi ustawienia i dane), nowa ikona, ładny instalator .dmg, więcej personalizacji, nowy podgląd | ✅ |
| 3.2.5 | Pełne tłumaczenie, moc komputera dla lokalnego AI, większy tekst bez przybliżania, porządki w pamięci świata | ✅ |
| 3.3 | **Optymalizacja** (szczegóły w [PLAN-3.3.md](PLAN-3.3.md)): pomiary każdego modułu, jeden wspólny tick, szybsze szukanie bloków, rzadsze skany, cele liczbowe | ✅ |
| 3.4 | **Poprawki** (kanał jasdeverp): zgłoszone błędy – czat i polecenia, kanał aktualizacji, „Zatrzymaj”, rozłączenia po uśpieniu Maca, drzwi, drzewa, jedzenie z bloków, kopanie rud | ✅ |
| 3.5 | **Niezawodność i drużyna**: test na prawdziwym serwerze przy każdym wydaniu (GitHub Actions), „Zgłoś problem” (paczka: dziennik + zdarzenia + stan + zdjęcie, bez adresu serwera), **kilka botów w jednej aplikacji** (razem albo osobno, takie same albo osobne ustawienia) i współpraca z botami Craftmate innych graczy | ✅ |
| 3.6 | **Strona Craftmate na GitHubie**: pobieranie zwykłymi plikami – main (zalecane), jasdeverp (nightly), wersja deweloperska; starsze wersje na GitHubie; regulamin i prywatność | ✅ |
| 3.6.3 | **Rój**: do 20 botów w osobnych wątkach, kolejka wejść, limit wg pamięci · strona: wyglad.css + projektant + animacja botów | ✅ |
| 3.6.14 | **Instinct++**: nauczony instynkt – prośby, które AI już rozwiązało i które się udały, bot robi od razu bez modelu · szybsze jądro przy wielu botach · przyciski przyszłych funkcji w aplikacji | zrobione |
| 3.7 | **Windows** (instalator .exe, te same aktualizacje, już z Instinct++), potem Linux | następna |
| 3.8 | **Tryb prosty i ekspercki** w ustawieniach, zgłaszanie błędów i kody błędów – tylko za zgodą, **ostatnie nowe funkcje** (przeniesione z 3.9) · rój wszedł wcześniej, w 3.6.3 | plan |
| 3.9 | **Nowe jądro**: 3.9.0 przepisuje całe jądro od zera – optymalizacja, usunięcie jak największej liczby błędów, nowe funkcje · 3.9.1 zapomniane funkcje · potem 3.9.x tylko poprawki, aż błędy znikną | plan |
| 4.0.0 | **Publiczna beta dla wszystkich** + **własny silnik** (fork Mineflayera, MIT, nazwa: Cubemind / Mindwalker – do wyboru): sami dodajemy nowe wersje Minecrafta (26.4+), bez czekania ~3 wersje na Mineflayera | cel |

## Jak bot uczy się w grze (3.1)
- **Umiejętności:** każdy plan z prostych czynności, który się udał, zapisuje się jako „cel → kroki”. Model dostaje
  najczęstsze jako wzory, więc podobne rzeczy robi szybciej i rzadziej się myli. Lista w panelu („Czego się nauczył”).
- **Lekcje:** każda porażka (bez przerwań) to lekcja „co → dlaczego”; model ich nie powtarza.
- **Dziennik decyzji:** `pamiec/nauka/decyzje.jsonl` – sytuacja → odpowiedź → wynik. To paliwo dla Instinct++:
  trening na udanych próbach (zostają tylko te, które zadziałały), potem kolejne rundy w grze.

## Sugestie do każdej wersji (TYLKO PROPOZYCJE – nic nie jest zatwierdzone)
To lista do przemyślenia. Piotrek decyduje, co wchodzi; kolejność i zakres mogą się zmienić. W aplikacji te punkty mają znaczek „sugestia”.
- **3.3 Optymalizacja:** szybki podgląd na localhoście (mapa w osobnym wątku, bez przycinania bota) · zakładka „Wydajność” w Alfie ·
  krótsze podpowiedzi dla modelu lokalnego · szybszy start i mniejszy instalator
- **3.5 Niezawodność i drużyna** (wydane): ucieczka z pułapek (zamknięcie w ziemi, dół bez sufitu, woda przy nogach) · mniej rozłączeń (powód
  w panelu i w zgłoszeniu, naprawa znanych przyczyn) · status zawsze zgodny z tym, co bot robi · sprzątanie bloków roboczych także daleko
  od bazy · kilka botów w jednej aplikacji · współpraca z botami innych graczy
- **3.6 Strona:** pobieranie (main / jasdeverp / deweloperska) · regulamin i prywatność · tłumaczenia sprawdzane przy każdym wydaniu
- **3.7 Windows:** instalator .exe w tym samym wyglądzie (z Instinct++) · wspólne ustawienia i pamięć świata · potem Linux (AppImage)
- **3.8 Instinct++ 2:** własny mały model do grania (z dziennika decyzji), „Pobierz dodatkowy model” · walka w grupie (ustawianie się, wybór celu) · test A/B z otwartym projektem AI do Minecrafta · bot sam proponuje
  ulepszenia z dziennika decyzji
- **3.9 Nowe jądro:** pomiary starego jądra przed przepisaniem (żeby było z czym porównać) · wszystkie testy t*.js muszą
  przejść także na nowym jądrze · lista znanych błędów, które nowe jądro ma usunąć
- **4.0 Własny silnik:** nazwa do wybrania (Mindwalker / Cubemind) · nowe wersje Minecrafta (np. 26.4) w dniu wydania · silnik jako osobna biblioteka MIT

## Pomysły (zbierane)
- ✅ (3.5) Kilka botów współpracujących (podział pracy) – dalej: dzielenie się wiedzą o świecie (domy, skrzynie) w drużynie, podział kopania rud.
- Mistrz budowy: projekt → makieta → akceptacja → budowa.
- Farmy (pszenica, trzcina, drzewa, kurczaki, prosta farma żelaza).
