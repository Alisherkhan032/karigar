#!/usr/bin/env bash
# Compile platform binaries with Bun and write checksums into dist/release/.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist/release"
ENTRY="$ROOT/src/index.ts"

mkdir -p "$OUT"
rm -f "$OUT"/karigar-* "$OUT"/SHA256SUMS.txt

build_one() {
  local target="$1"
  local outfile="$2"
  echo "Building $outfile ($target)..."
  bun build --compile --target="$target" --outfile "$outfile" "$ENTRY"
}

build_one bun-darwin-arm64 "$OUT/karigar-darwin-arm64"
build_one bun-darwin-x64 "$OUT/karigar-darwin-x64"
build_one bun-linux-x64 "$OUT/karigar-linux-x64"
build_one bun-windows-x64 "$OUT/karigar-windows-x64.exe"

# Ad-hoc sign macOS binaries when running on macOS (CI Linux skips this).
if [[ "$(uname -s)" == "Darwin" ]]; then
  codesign --sign - --force "$OUT/karigar-darwin-arm64" || true
  codesign --sign - --force "$OUT/karigar-darwin-x64" || true
fi

(
  cd "$OUT"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum karigar-* > SHA256SUMS.txt
  else
    shasum -a 256 karigar-* > SHA256SUMS.txt
  fi
)

echo "Artifacts in $OUT:"
ls -lh "$OUT"
