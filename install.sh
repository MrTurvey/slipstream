#!/bin/sh
# Install slipstream on Linux, macOS or FreeBSD:
#   curl -fsSL https://raw.githubusercontent.com/MrTurvey/slipstream/master/install.sh | sh
# Installs to /usr/local/bin if writable, otherwise ~/.local/bin.
# Set SLIPSTREAM_INSTALL_DIR=/some/dir to choose.
set -eu

REPO="MrTurvey/slipstream"
BASE="https://github.com/$REPO/releases/latest/download"

os=$(uname -s | tr '[:upper:]' '[:lower:]')
case "$os" in
  linux | darwin | freebsd) ;;
  *) echo "Unsupported OS '$os'. Download a binary from https://github.com/$REPO/releases" >&2; exit 1 ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=amd64 ;;
  aarch64 | arm64) arch=arm64 ;;
  armv6* | armv7* | armhf | arm) arch=arm ;;
  i386 | i686) arch=386 ;;
  *) echo "Unsupported CPU '$(uname -m)'. Download a binary from https://github.com/$REPO/releases" >&2; exit 1 ;;
esac

asset="slipstream-$os-$arch"
dir="${SLIPSTREAM_INSTALL_DIR:-}"
if [ -z "$dir" ]; then
  if [ -w /usr/local/bin ]; then dir=/usr/local/bin; else dir="$HOME/.local/bin"; fi
fi
mkdir -p "$dir"

fetch() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"; else wget -qO "$2" "$1"; fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Downloading $asset..."
fetch "$BASE/$asset" "$tmp/slipstream"
fetch "$BASE/checksums.txt" "$tmp/checksums.txt"

expected=$(grep "[ *]$asset\$" "$tmp/checksums.txt" | cut -d' ' -f1)
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/slipstream" | cut -d' ' -f1)
else
  actual=$(shasum -a 256 "$tmp/slipstream" | cut -d' ' -f1)
fi
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "Checksum check failed for $asset; not installing." >&2
  exit 1
fi

chmod +x "$tmp/slipstream"
mv "$tmp/slipstream" "$dir/slipstream"
echo "Installed $dir/slipstream ($("$dir/slipstream" --version))"

case ":$PATH:" in
  *":$dir:"*) echo "Run: slipstream" ;;
  *) echo "Add $dir to your PATH, or run: $dir/slipstream" ;;
esac
