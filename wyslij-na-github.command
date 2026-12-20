#!/bin/bash
# Wysyła Craftmate na GitHub i uruchamia budowanie aplikacji (numer wersji nadaje GitHub).
# Kanał z WYDANIE.txt: brak „kanal:” = główny (gałąź main, wersje v2.x – tylko Piotrek),
# „kanal: jasdeverp” = gałąź kolegi (wersje jasdeverp-v1.x, wydania testowe). Main dla kolegi jest zablokowany.
# Historia na GitHubie zostaje: nowy commit idzie NA WIERZCH tego, co już tam jest (bez nadpisywania siłą).
# Wymaga: git (jest na Macu) i gh (brew install gh). Przy pierwszym razie zaloguje Cię do GitHuba.
cd "$(dirname "$0")" || exit 1
set -e

REPO="piotrekkulik2014-byte/craftmate"   # wspólna strona projektu (Piotrek + współpracownicy)

if ! command -v gh >/dev/null 2>&1; then
  echo "→ Instaluję GitHub CLI (gh)…"
  brew install gh
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "→ Logowanie do GitHuba (otworzy się przeglądarka)…"
  gh auth login --web --git-protocol https -s workflow
fi
gh auth setup-git >/dev/null 2>&1 || true
JA="$(gh api user -q .login)"
WLASCICIEL="${REPO%%/*}"

RODZAJ="$(grep -m1 -i '^rodzaj:' WYDANIE.txt 2>/dev/null | sed 's/.*: *//' | tr -d '\r ')"
KANAL="$(grep -m1 -iE '^kana(l|ł):' WYDANIE.txt 2>/dev/null | sed 's/.*: *//' | tr -d '\r ' | tr 'A-Z' 'a-z')"
case "$KANAL" in ""|main|glowny|główny) KANAL="" ;; esac
GALAZ="${KANAL:-main}"
if [ -z "$KANAL" ] && [ "$JA" != "$WLASCICIEL" ]; then
  echo "✗ Jesteś zalogowany jako $JA – na kanał główny (main) wysyła tylko $WLASCICIEL."
  echo "  Wpisz w WYDANIE.txt linijkę:  kanal: $JA   (albo swój nick kanału) i uruchom jeszcze raz."
  exit 1
fi

# numer: najwyższy tag kanału + rodzaj (tak samo liczy GitHub)
PRE="v"; [ -n "$KANAL" ] && PRE="$KANAL-v"
OSTATNIA="$(git ls-remote --tags "https://github.com/$REPO.git" 2>/dev/null | sed 's#.*refs/tags/##; s#\^{}##' | grep "^$PRE[0-9]" | sed "s#^$PRE##" | sort -V | tail -1)"
if [ -z "$OSTATNIA" ] && [ -n "$KANAL" ]; then WERSJA="${PRE}1.0.0"; else
  IFS=. read -r A B C <<< "${OSTATNIA:-0.0.0}"
  case "$RODZAJ" in
    duza|duża) A=$((A+1)); B=0; C=0 ;;
    aktualizacja) B=$((B+1)); C=0 ;;
    *) C=$((C+1)) ;;
  esac
  WERSJA="$PRE$A.$B.$C"
fi
WYM="$(grep -m1 -iE '^wersja:' WYDANIE.txt 2>/dev/null | sed 's/.*: *v\{0,1\}//' | tr -d '\r ')"
if [ -n "$WYM" ] && ! git ls-remote --tags "https://github.com/$REPO.git" "refs/tags/$PRE$WYM" | grep -q .; then WERSJA="$PRE$WYM"; fi
echo "→ Kanał: ${KANAL:-główny} (gałąź $GALAZ) · ostatnia: ${OSTATNIA:-brak} · ${RODZAJ:-poprawka} → $WERSJA"

# wysyłka: brak uprawnienia „workflow” (zmiany w .github/workflows) → jednorazowo dopisz je do logowania i ponów
wyslij() {
  if ! git push "$@" 2>/tmp/cb-push.txt; then
    cat /tmp/cb-push.txt
    if grep -qi "workflow" /tmp/cb-push.txt; then
      echo "→ GitHub chce uprawnienia do plików workflow – potwierdź w przeglądarce…"
      gh auth refresh -h github.com -s workflow
      gh auth setup-git
      git push "$@"
    elif grep -qiE "rule|protected|GH013" /tmp/cb-push.txt; then
      echo "✗ GitHub nie pozwala wysłać na gałąź $GALAZ (zablokowana regułą). Sprawdź „kanal:” w WYDANIE.txt."; return 1
    else
      return 1
    fi
  fi
}

[ -d .git ] || git init -q -b main
git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$REPO.git"
git fetch -q origin 2>/dev/null || true

# KOLEGA (nie właściciel): bez dostępu do repozytorium – kopia (fork) + prośba o zmiany do gałęzi jego kanału;
# automat na GitHubie sam ją wlewa (gdy zmienione są tylko pliki app/… i WYDANIE.txt) i robi wydanie „kanał-v…”
if [ "$JA" != "$WLASCICIEL" ]; then
  if ! git rev-parse -q --verify "origin/$GALAZ" >/dev/null; then echo "✗ Na GitHubie nie ma gałęzi $GALAZ – poproś $WLASCICIEL, żeby ją założył."; exit 1; fi
  gh repo fork "$REPO" --clone=false --remote=false >/dev/null 2>&1 || true
  KOPIA="https://github.com/$JA/${REPO#*/}.git"
  git remote get-url kopia >/dev/null 2>&1 || git remote add kopia "$KOPIA"
  git reset -q --soft "origin/$GALAZ"
  git add -A
  if git diff --cached --quiet; then echo "→ Brak zmian względem kanału $GALAZ na GitHubie – nie ma czego wysłać."; exit 0; fi
  ZMIANY_POZA="$(git diff --cached --name-only | grep -vE '^(app/.+|WYDANIE\.txt|PLAN-3\.0\.md|README\.md|DO-ZROBIENIA\.md|package\.json|package-lock\.json)$' || true)"
  if [ -n "$ZMIANY_POZA" ]; then
    echo "✗ Te pliki może zmieniać tylko $WLASCICIEL – cofnij w nich zmiany:"; echo "$ZMIANY_POZA"
    echo "  (najprościej: pobierz najnowszy kod kanału i przenieś do niego tylko swoje zmiany z app/)"; exit 1
  fi
  git commit -q -m "Craftmate $WERSJA"
  for i in 1 2 3 4 5; do git push -q -f kopia "HEAD:refs/heads/$GALAZ" && break; echo "→ Czekam, aż GitHub zrobi kopię…"; sleep 5; done
  if gh pr view "$JA:$GALAZ" -R "$REPO" >/dev/null 2>&1; then echo "→ Prośba o zmiany już jest – zaktualizowana."
  else gh pr create -R "$REPO" --base "$GALAZ" --head "$JA:$GALAZ" --title "Craftmate $WERSJA" --body "Wysłane skryptem kanału $GALAZ. $(grep -A50 -i '^# co nowego' WYDANIE.txt | tail -n +2)"; fi
  echo ""
  echo "✓ Wysłane: Craftmate $WERSJA → automat sprawdzi pliki, wleje do $GALAZ i zrobi wydanie (ok. 10 min)."
  echo "  Postęp i odpowiedź automatu: https://github.com/$REPO/pulls"
  open "https://github.com/$REPO/pulls"
  exit 0
fi
# nowy commit na wierzchu tego, co już jest na GitHubie (gałąź kanału, a jak jej jeszcze nie ma – main)
if git rev-parse -q --verify "origin/$GALAZ" >/dev/null; then BAZA="origin/$GALAZ"
elif git rev-parse -q --verify origin/main >/dev/null; then BAZA="origin/main"; else BAZA=""; fi
PRZED="$(git rev-parse -q --verify "origin/$GALAZ" || true)"
[ -n "$BAZA" ] && git reset -q --soft "$BAZA"
git add -A
if git diff --cached --quiet; then echo "→ Brak zmian w kodzie względem GitHuba."
else git commit -q -m "Craftmate $WERSJA"; fi   # błąd zapisu = koniec z komunikatem gita (nie „brak zmian”)
# 3.6: strona Craftmate (GitHub Pages) – włącza ją raz właściciel; potem buduje ją sama akcja „Strona”
if [ "$JA" = "$WLASCICIEL" ] && [ "$GALAZ" = "main" ] && ! gh api "repos/$REPO/pages" >/dev/null 2>&1; then
  if gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1; then echo "→ Włączona strona Craftmate (GitHub Pages)"
  else echo "→ Nie udało się włączyć strony – na GitHubie: Settings → Pages → Source: GitHub Actions"; fi
fi
wyslij -u origin "HEAD:refs/heads/$GALAZ"

# nic nowego nie poszło (ten sam kod, np. po usunięciu wydania) → uruchom budowanie ręcznie
if [ -n "$PRZED" ] && [ "$PRZED" = "$(git rev-parse HEAD)" ]; then
  echo "→ Ten kod już jest na GitHubie – uruchamiam budowanie i wydanie jeszcze raz…"
  gh workflow run release.yml --ref "$GALAZ" -R "$REPO"
fi

URL="https://github.com/$REPO"
echo ""
echo "✓ Wysłane: Craftmate $WERSJA (gałąź $GALAZ)"
echo "  Budowanie trwa ok. 5–10 minut: $URL/actions"
echo "  Potem wydanie będzie tu: $URL/releases"
[ "$GALAZ" = "main" ] && echo "  Strona: https://${WLASCICIEL}.github.io/${REPO#*/}/"
open "$URL/actions"
