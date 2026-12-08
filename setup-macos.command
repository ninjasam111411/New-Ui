#!/bin/bash
# Canvas — macOS (and Linux) installer. Double-click on macOS, or run ./setup-macos.command
# Thin wrapper: setup.sh finds Node, setup.mjs does the work; Windows runs setup.mjs too.
case "$0" in
  */*) cd "${0%/*}" || exit 1 ;;
  *) cd . || exit 1 ;;
esac

bash setup.sh "$@"
code=$?

if [ "$code" -eq 130 ]; then
  printf "\n  Server stopped.\n"
elif [ "$code" -ne 0 ]; then
  printf "\n  Setup stopped with code %s. The messages above say why.\n" "$code"
  printf "  From Terminal:   bash setup.sh\n"
fi

# Only hold the window open for a double-click (or a failure), never for a terminal with args.
if [ -t 0 ] && { [ "$#" -eq 0 ] || [ "$code" -ne 0 ]; }; then
  printf "\n  Press Return to close this window."
  read -r _
fi
exit "$code"
