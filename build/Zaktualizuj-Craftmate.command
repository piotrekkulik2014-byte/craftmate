#!/bin/bash
# AKTUALIZATOR Craftmate (osobny plik z GitHuba) – dla starszych instalacji, które nie umieją się same podmienić.
# Pobiera najnowszą pełną wersję, zamyka aplikację, podmienia ją (ustawienia, pamięć bota i klucze zostają),
# uruchamia ponownie i usuwa pliki tymczasowe. Od 2.8.3 aplikacja robi to sama (przycisk „Zaktualizuj”).
# Użycie: bash ~/Downloads/Zaktualizuj-Craftmate.command            (kanał główny)
#         bash ~/Downloads/Zaktualizuj-Craftmate.command jasdeverp  (wersje Jasia)
set -e
REPO="${CRAFTMATE_REPO:-piotrekkulik2014-byte/craftmate}"
KANAL="${1:-}"
if [ -d "$HOME/Applications/Craftmate.app" ] && [ ! -d "/Applications/Craftmate.app" ]; then APP="$HOME/Applications/Craftmate.app"; else APP="/Applications/Craftmate.app"; fi
if [ -n "$KANAL" ]; then URL="https://github.com/$REPO/releases/download/kanal-$KANAL/Craftmate-mac-arm64.zip"
else URL="https://github.com/$REPO/releases/latest/download/Craftmate-mac-arm64.zip"; fi

TMP="$(mktemp -d /tmp/craftmate-aktualizacja.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
echo "→ Pobieram najnowszą wersję${KANAL:+ (kanał $KANAL)}…"
curl -fL --progress-bar -o "$TMP/a.zip" "$URL"
echo "→ Rozpakowuję…"
ditto -x -k "$TMP/a.zip" "$TMP/x"
NEW="$(find "$TMP/x" -maxdepth 3 -type d -name 'Craftmate.app' | head -1)"
[ -n "$NEW" ] || { echo "✗ W pobranej paczce nie ma aplikacji."; exit 1; }

if pgrep -x "Craftmate" >/dev/null; then
  echo "→ Zamykam Craftmate…"
  osascript -e 'quit app "Craftmate"' >/dev/null 2>&1 || true
  for i in $(seq 1 50); do pgrep -x "Craftmate" >/dev/null || break; sleep 0.2; done
  pkill -x "Craftmate" 2>/dev/null || true
fi
echo "→ Podmieniam aplikację…"
rm -rf "$APP.stara"
[ -d "$APP" ] && mv "$APP" "$APP.stara"
if ditto "$NEW" "$APP"; then rm -rf "$APP.stara"; else rm -rf "$APP"; [ -d "$APP.stara" ] && mv "$APP.stara" "$APP"; echo "✗ Nie udało się – zostawiłem starą wersję."; exit 1; fi
xattr -cr "$APP" 2>/dev/null || true
codesign --force --deep --sign - "$APP" 2>/dev/null || true
echo "✓ Gotowe – uruchamiam Craftmate. Kolejne aktualizacje zrobi już sama aplikacja."
open "$APP"
