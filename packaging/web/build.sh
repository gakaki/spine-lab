#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/Cargo.toml" | head -n 1)"
OUT="$ROOT/dist/SpineLab-web"
ZIP="$ROOT/dist/SpineLab-${VERSION}-web.zip"

rm -rf "$OUT"
mkdir -p "$OUT"
cp -R "$ROOT/web/." "$OUT/"

(cd "$ROOT/dist" && zip -qr "$(basename "$ZIP")" "SpineLab-web")
(cd "$ROOT/dist" && shasum -a 256 "$(basename "$ZIP")" > "SHA256SUMS-web.txt")

echo "$OUT"
echo "$ZIP"
