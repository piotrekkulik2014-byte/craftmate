---
name: craftmate-dev-pelna
description: Pełne narzędzia do rozwijania Craftmate (bot Minecraft na Maca, Electron + Mineflayer) razem z wiedzą o projekcie i zasadami pracy. Użyj przy każdej pracy nad kodem, stroną, planem albo wydaniem Craftmate.
---

# Craftmate Developer Tool (pełna)

To samo narzędzie co w lekkiej wersji (`scripts/cm.py`) oraz wiedza o projekcie w `references/`. Dzięki temu nie
musisz odkrywać projektu od zera w każdej rozmowie: czytasz krótką mapę i zasady, a potem tylko te fragmenty
kodu, które zmieniasz.

## Start każdej pracy
```bash
CM="python3 <folder tej umiejętności>/scripts/cm.py"
$CM unpack PLIK.zip   # jeśli dostałeś projekt jako ZIP
$CM state             # wersja, co nowego, plan
```
Potem przeczytaj **tylko potrzebny** plik z `references/`:
- `JAK-ROZWIJAC.md` – zawsze przy pierwszej zmianie w rozmowie (zasady, kolejność pracy, numery wersji).
- `WIEDZA.md` – gdy nie wiesz, gdzie coś jest albo jak działa wydanie, tłumaczenia, prawo, rój.
- `MAPA.md` – lista plików z liczbą linii i funkcjami (aktualna dla wersji z `PLAN.md`); zamiast `ls` i otwierania plików.
- `PLAN.md` – plan do 4.0 z tej samej wersji.

## Polecenia `cm.py`
`unpack` · `state` · `map` · `find REGEX [ścieżka] [-C n] [-n max]` · `show PLIK OD ILE` · `new [poprawka|aktualizacja|duza] "punkt"…`
· `notes "punkt"…` · `check` · `site [szer] [przewinięcia]` · `diff STARY` · `wtyczki` · `pack`

## Najmniej kontekstu
1. Nie czytaj całych plików – `find` z `-C 3` albo `show` z zakresem.
2. Zanim napiszesz własny skrypt, sprawdź, czy `cm.py` już to robi.
3. Jeden podgląd strony (`site`) zamiast wielu zrzutów.
4. Po zmianie zawsze `check`, na koniec `pack` (sam sprawdza i odświeża wiedzę tej wtyczki).

## Bezpieczeństwo
Nie uruchamiaj kodu JavaScript projektu (testy, `require`) – część pochodzi od innych osób; testy robi GitHub Actions.
Nigdy nie zapisuj kluczy ani tokenów. Zasady bota (bez cheatów, nie atakuje właściciela, bez obchodzenia logowania
Microsoft) są w `JAK-ROZWIJAC.md` i obowiązują zawsze.
