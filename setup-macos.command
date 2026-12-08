#!/bin/bash
# Canvas — macOS (and Linux) installer. Double-click on macOS, or run ./setup-macos.command
# It is a thin wrapper: the installer itself is setup.mjs (the same file Windows uses).
cd "$(dirname "$0")" || exit 1

# Finder launches this with a bare PATH: no Homebrew, no nvm, no Volta, no asdf shims.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.asdf/shims:$PATH"
if ! command -v node >/dev/null 2>&1; then
  for nvm_sh in "$HOME/.nvm/nvm.sh" "/opt/homebrew/opt/nvm/nvm.sh" "/usr/local/opt/nvm/nvm.sh"; do
    if [ -s "$nvm_sh" ]; then
      # shellcheck disable=SC1090
      . "$nvm_sh" >/dev/null 2>&1 || true
      if command -v nvm >/dev/null 2>&1; then
        nvm use --silent default >/dev/null 2>&1 || nvm use --silent node >/dev/null 2>&1 || true
      fi
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  cat <<'MESSAGE'

  Canvas needs Node.js 20 or newer, and "node" was not found.

  Install it with:   brew install node
  or download it from https://nodejs.org, then double-click this file again.

  If you use nvm, run this in Terminal instead:   node setup.mjs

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
