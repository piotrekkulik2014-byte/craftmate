#!/bin/bash
# Instalator Craftmate: kopiuje aplikację do folderu Aplikacje i podpisuje ją lokalnie,
# żeby macOS na procesorach Apple ją uruchomił (aplikacja nie jest z App Store).
cd "$(dirname "$0")" || exit 1
APP="Craftmate.app"
if [ ! -d "$APP" ]; then echo "Nie widzę $APP obok tego pliku."; read -r -p "Enter, aby zamknąć"; exit 1; fi
echo "→ Kopiuję do /Applications…"
rm -rf "/Applications/$APP"
cp -R "$APP" /Applications/ || { echo "Nie udało się skopiować."; exit 1; }
echo "→ Zdejmuję blokadę pobranego pliku…"
xattr -cr "/Applications/$APP"
echo "→ Podpisuję lokalnie (ad-hoc)…"
codesign --force --deep --sign - "/Applications/$APP" 2>/dev/null
echo "✓ Gotowe! Uruchamiam Craftmate."
open "/Applications/$APP"
