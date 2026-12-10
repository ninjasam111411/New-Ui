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

# A downloaded .command carries macOS's quarantine flag; double-clicking it then shows
# "Not Opened — Apple could not verify …". Running this script is not checked that way,
# so drop the flag on the launchers here and the next double-click just works.
if [ "$(uname -s 2>/dev/null)" = "Darwin" ] && command -v xattr >/dev/null 2>&1; then
  for file in setup.sh setup-macos.command; do
    [ -f "$file" ] || continue
    if [ -n "$(xattr -p com.apple.quarantine "$file" 2>/dev/null)" ]; then
      if xattr -d com.apple.quarantine "$file" 2>/dev/null; then
        if [ "$file" = setup-macos.command ]; then
          printf "  Cleared macOS's download flag on setup-macos.command — a double-click works now\n"
        else
          printf "  Cleared macOS's download flag on %s\n" "$file"
        fi
      else
        printf "  Could not clear macOS's download flag on %s — keep starting it with: bash setup.sh\n" "$file"
      fi
    fi
  done
fi

# Finder and some launchers start with a bare PATH, so look where Node usually is.
find_node() {
  command -v node >/dev/null 2>&1 && return 0
  PATH="/opt/homebrew/bin:/usr/local/bin:${HOME:-}/.local/share/mise/shims:${HOME:-}/.nodenv/shims:${HOME:-}/.volta/bin:${HOME:-}/.asdf/shims:$PATH"
  for dir in /opt/homebrew/opt/node/bin /opt/homebrew/opt/node@20/bin /opt/homebrew/opt/node@22/bin \
             /usr/local/opt/node/bin /usr/local/opt/node@20/bin /usr/local/opt/node@22/bin; do
    [ -d "$dir" ] && PATH="$dir:$PATH"
  done
  for dir in "${HOME:-}/Library/Application Support/fnm/node-versions/"*/installation/bin \
             "${HOME:-}/.local/share/fnm/node-versions/"*/installation/bin \
             "${HOME:-}/.nvm/versions/node/"*/bin; do
    [ -d "$dir" ] && PATH="$dir:$PATH"
  done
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

# No Node anywhere? Download a private copy into this folder. nodejs.org's tarball
# needs no admin password and no Homebrew, and it lives in .canvas-node, which
# updates never touch, so the next run finds it with no download at all.
NODE_MAJOR=22
NODE_HOME=".canvas-node"

fetch() {
  # $1 url, $2 destination file
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 --connect-timeout 20 "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    return 1
  fi
}

bundle_node() {
  if [ -x "$NODE_HOME/bin/node" ] && "./$NODE_HOME/bin/node" -p 'process.versions.node' >/dev/null 2>&1; then
    PATH="$PWD/$NODE_HOME/bin:$PATH"
    export PATH
    printf '  Using the Node.js saved in %s\n' "$NODE_HOME"
    return 0
  fi

  case "$(uname -s 2>/dev/null)" in
    Darwin) node_os=darwin ;;
    Linux) node_os=linux ;;
    *) return 1 ;;
  esac
  case "$(uname -m 2>/dev/null)" in
    arm64|aarch64) node_arch=arm64 ;;
    x86_64|amd64) node_arch=x64 ;;
    *) return 1 ;;
  esac
  command -v tar >/dev/null 2>&1 || return 1

  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  work="$(mktemp -d "${TMPDIR:-/tmp}"/canvas-node.XXXXXX)" || return 1
  printf '  No Node 20 or newer found. Downloading Node %s LTS (about 50 MB, once) …\n' "$NODE_MAJOR"

  if ! fetch "$base/SHASUMS256.txt" "$work/SHASUMS256.txt"; then
    rm -rf "$work"
    return 1
  fi
  pattern="  node-v[0-9.]+-${node_os}-${node_arch}\.tar\.gz$"
  line="$(grep -E "$pattern" "$work/SHASUMS256.txt" | head -n 1)"
  if [ -z "$line" ]; then
    rm -rf "$work"
    return 1
  fi
  expected="${line%% *}"
  file="${line##* }"

  if ! fetch "$base/$file" "$work/$file"; then
    rm -rf "$work"
    return 1
  fi
  actual=""
  if command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$work/$file")"
  elif command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$work/$file")"
  fi
  actual="${actual%% *}"
  if [ -z "$actual" ]; then
    printf '  ✗ No shasum or sha256sum here, so the download cannot be checked. Not using it.\n'
    rm -rf "$work"
    return 1
  fi
  if [ "$actual" != "$expected" ]; then
    printf '  ✗ The download did not match the checksum nodejs.org publishes. Not using it.\n'
    rm -rf "$work"
    return 1
  fi

  if ! mkdir -p "$work/unpack" || ! tar -xzf "$work/$file" -C "$work/unpack" --strip-components=1; then
    rm -rf "$work"
    return 1
  fi
  rm -rf "$NODE_HOME"
  if ! mv "$work/unpack" "$NODE_HOME"; then
    rm -rf "$work"
    return 1
  fi
  rm -rf "$work"

  if [ ! -x "$NODE_HOME/bin/node" ]; then
    return 1
  fi
  PATH="$PWD/$NODE_HOME/bin:$PATH"
  export PATH
  bundled_version="$(./"$NODE_HOME/bin/node" -p 'process.versions.node' 2>/dev/null)"
  if [ -z "$bundled_version" ]; then
    bundled_version="$NODE_MAJOR"
  fi
  printf '  ✓ Node.js %s saved in %s — no admin password, nothing installed system-wide\n' \
    "$bundled_version" "$NODE_HOME"
  return 0
}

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

# Node 20 or newer, from this Mac or from the copy this folder keeps.
need_bundled=0
if find_node; then
  major_now="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  case "$major_now" in
    ''|*[!0-9]*) major_now=0 ;;
  esac
  if [ "$major_now" -lt 20 ]; then
    printf '  Node %s is too old. Getting Node %s for this folder.\n' \
      "$(node -v 2>/dev/null || echo '?')" "$NODE_MAJOR"
    need_bundled=1
  fi
else
  need_bundled=1
fi

if [ "$need_bundled" -eq 1 ] && ! bundle_node; then
  printf '%s\n' \
    "" \
    "  ✗ Canvas needs Node.js 20 or newer, and the download did not work." \
    "" \
    "  Install it by hand, then run this again:" \
    "" \
    "    Homebrew        brew install node" \
    "    Installer       https://nodejs.org" \
    "    nvm             curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash" \
    "                    then open a new Terminal and run: nvm install 20" \
    "" \
    "  Check the connection, then run:   bash setup.sh" \
    ""
  exit 1
fi

# --macos pins the Unix install path. setup.mjs still handles the build, the
# port, and starting the server.
exec node setup.mjs --macos "$@"
