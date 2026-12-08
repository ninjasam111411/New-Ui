#!/bin/bash
# Canvas — macOS (and Linux) installer. Double-click on macOS, or run ./setup-macos.command
# It is a thin wrapper: the installer itself is setup.mjs (the same file Windows uses).
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  cat <<'MESSAGE'

  Canvas needs Node.js 20 or newer, and "node" is not on your PATH.

  Install it with:   brew install node
  or download it from https://nodejs.org, then double-click this file again.

MESSAGE
  printf "Press Return to close."
  read -r _
  exit 1
fi

node setup.mjs --macos "$@"
code=$?

if [ "$code" -ne 0 ]; then
  printf "\n  Setup stopped with code %s. The messages above say why.\n" "$code"
fi

printf "\n  Press Return to close this window."
read -r _
exit "$code"
