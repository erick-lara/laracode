#!/bin/sh
# Installs or updates the Laracode desktop app on a Mac.
#
#   curl -fsSL https://raw.githubusercontent.com/erick-lara/laracode/main/scripts/install-laracode.sh | sh
#
# LARACODE_DOWNLOAD_URL replaces the folder the files are downloaded from.
set -eu

fail() {
  printf 'Laracode install: %s\n' "$1" >&2
  exit 1
}

# A function, so a download cut short runs nothing.
main() {
  base="${LARACODE_DOWNLOAD_URL:-https://github.com/erick-lara/laracode/releases/latest/download}"
  [ "$(uname -s)" = Darwin ] || fail "this script is for macOS. On Windows use install-laracode.ps1."
  # A terminal under Rosetta reports x86_64 on Apple Silicon.
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arch=arm64; else arch=x64; fi
  file="Laracode-mac-$arch.zip"
  if pgrep -x Laracode >/dev/null; then fail "Laracode is open. Quit it, then run this again."; fi

  apps=/Applications
  if [ ! -w "$apps" ]; then
    apps="$HOME/Applications"
    mkdir -p "$apps"
  fi

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  printf 'Downloading %s\n' "$file"
  curl -fL --retry 3 --progress-bar "$base/$file" -o "$tmp/$file" ||
    fail "could not download $base/$file"
  curl -fsSL --retry 3 "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" ||
    fail "could not download $base/SHA256SUMS"
  (cd "$tmp" && grep "  $file\$" SHA256SUMS | shasum -a 256 -c - >/dev/null) ||
    fail "$file does not match its checksum"

  ditto -x -k "$tmp/$file" "$tmp/new"
  [ -d "$tmp/new/Laracode.app" ] || fail "$file holds no Laracode.app"
  if [ -e "$apps/Laracode.app" ]; then mv "$apps/Laracode.app" "$tmp/old.app"; fi
  if ! mv "$tmp/new/Laracode.app" "$apps/Laracode.app"; then
    if [ -e "$tmp/old.app" ]; then mv "$tmp/old.app" "$apps/Laracode.app"; fi
    fail "could not write to $apps"
  fi
  printf 'Installed %s\nOpen it with: open -a Laracode\n' "$apps/Laracode.app"
}

main
