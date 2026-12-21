#!/bin/sh
# Build slipstream for every supported platform into dist/.
#   sh scripts/build.sh            version from git, or "dev"
#   sh scripts/build.sh v2.0.0     explicit version
set -eu
cd "$(dirname "$0")/.."

VERSION=${1:-$(git describe --tags --always 2>/dev/null || echo dev)}
TARGETS="
linux/amd64 linux/arm64 linux/arm linux/386
darwin/amd64 darwin/arm64
windows/amd64 windows/arm64 windows/386
freebsd/amd64
"

rm -rf dist
mkdir dist
for target in $TARGETS; do
  os=${target%/*}
  arch=${target#*/}
  ext=""
  [ "$os" = windows ] && ext=".exe"
  out="dist/slipstream-$os-$arch$ext"
  echo "building $out"
  # GOARM=6 also runs on ARMv7 boards and the original Raspberry Pi / Pi Zero.
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch GOARM=6 \
    go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "$out" .
done

cd dist
# Standard "hash  name" lines (some sha256sum builds write "hash *name").
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum slipstream-* | sed 's/ \*/  /' > checksums.txt
else
  shasum -a 256 slipstream-* > checksums.txt
fi
echo "done: $(ls slipstream-* | wc -l | tr -d ' ') binaries in dist/"
