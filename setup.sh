#!/usr/bin/env bash
# Canvas setup for a terminal on macOS and Linux.
#
#   bash setup.sh                  install, build, start the server
#   bash setup.sh --no-dev         install and build only
#   bash setup.sh --port 3001      serve on another port
#
# `bash setup.sh` works even when the zip lost its execute permission, which is
# the usual reason double-clicking setup-macos.command does nothing. Everything
# here is a launcher: the installer itself is setup.mjs, the same file Windows
# runs. No sudo, no global installs, no changes outside this folder.

set -u

# Pure-bash path handling: this must work with an empty PATH (Finder launches).
case "$0" in
  */*) cd "${0%/*}" || exit 1 ;;
  *) cd . || exit 1 ;;
esac

# Finder and some launchers start with a bare PATH, so look where Node usually is.
find_node() {
  command -v node >/dev/null 2>&1 && return 0
  PATH="/opt/homebrew/bin:/usr/local/bin:${HOME:-}/.volta/bin:${HOME:-}/.asdf/shims:${HOME:-}/.local/share/fnm/aliases/default/bin:$PATH"
  export PATH
  command -v node >/dev/null 2>&1 && return 0
  for nvm_sh in "${HOME:-}/.nvm/nvm.sh" "/opt/homebrew/opt/nvm/nvm.sh" "/usr/local/opt/nvm/nvm.sh"; do
    if [ -s "$nvm_sh" ]; then
      # shellcheck disable=SC1090
      . "$nvm_sh" >/dev/null 2>&1 || true
      if command -v nvm >/dev/null 2>&1; then
        nvm use --silent default >/dev/null 2>&1 || nvm use --silent node >/dev/null 2>&1 || true
      fi
      break
    fi
  done
  command -v node >/dev/null 2>&1
}

if ! find_node; then
  printf '%s\n' \
    "" \
    "  ✗ Node.js was not found." \
    "" \
    "  Canvas needs Node.js 20 or newer. Pick one:" \
    "" \
    "    Homebrew        brew install node" \
    "    Installer       https://nodejs.org" \
    "    nvm             curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash" \
    "                    then open a new Terminal and run: nvm install 20" \
    "" \
    "  After installing, run this again:   bash setup.sh" \
    ""
  exit 1
fi

node_version="$(node -p 'process.versions.node' 2>/dev/null || echo unknown)"
node_major="${node_version%%.*}"
if [ "${node_major:-0}" -lt 20 ] 2>/dev/null; then
  printf '%s\n' \
    "" \
    "  ✗ Node v$node_version is too old. Canvas needs Node 20 or newer." \
    "" \
    "    Homebrew        brew install node" \
    "    nvm             nvm install 20 && nvm use 20" \
    "    Installer       https://nodejs.org" \
    "" \
    "  Found at: $(command -v node)" \
    ""
  exit 1
fi

printf '%s\n' "✓ Canvas in $(pwd)" "✓ node v$node_version at $(command -v node)" ""

if [ ! -f setup.mjs ]; then
  printf '%s\n' \
    "" \
    "  ✗ setup.mjs is not next to setup.sh." \
    "" \
    "  Unzip the whole Canvas folder (the one containing setup.sh and setup.mjs)," \
    "  cd into it, then run:   bash setup.sh" \
    ""
  exit 1
fi

# --macos pins the Unix install path. setup.mjs still handles the build, the
# port, and starting the server.
exec node setup.mjs --macos "$@"
