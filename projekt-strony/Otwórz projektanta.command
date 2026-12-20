#!/bin/bash
# Otwiera projektanta wyglądu strony Craftmate w przeglądarce (działa tylko na tym Macu, nic nie wysyła).
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Brakuje python3. Zainstaluj narzędzia Xcode: xcode-select --install"
  read -r -p "Enter, żeby zamknąć…"
  exit 1
fi
python3 serwer.py
