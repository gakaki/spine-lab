#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -n 1)"
BUILD="${BUILD:-1}"
ARCH="$(uname -m)"
APP="$ROOT/dist/SpineLab.app"
STAGE="$ROOT/dist/dmg-stage"
DMG="$ROOT/dist/SpineLab-${VERSION}-macos-${ARCH}.dmg"
ZIP="$ROOT/dist/SpineLab-${VERSION}-macos-${ARCH}.zip"

if [[ "${SPINE_LAB_SKIP_BUILD:-0}" != "1" ]]; then
  cargo build --release --locked
fi

rm -rf "$APP" "$STAGE"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$ROOT/target/release/spine-lab" "$APP/Contents/MacOS/spine-lab"
chmod +x "$APP/Contents/MacOS/spine-lab"
cp "$ROOT/assets/icon.icns" "$APP/Contents/Resources/SpineLab.icns"
sed \
  -e "s/__VERSION__/${VERSION}/g" \
  -e "s/__BUILD__/${BUILD}/g" \
  "$ROOT/packaging/macos/Info.plist" > "$APP/Contents/Info.plist"

codesign --force --deep --sign - "$APP" >/dev/null

mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/SpineLab.app"
ln -s /Applications "$STAGE/Applications"
hdiutil create \
  -volname "Spine Lab" \
  -srcfolder "$STAGE" \
  -ov \
  -format UDZO \
  "$DMG" >/dev/null

ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"
(
  cd "$ROOT/dist"
  shasum -a 256 "$(basename "$DMG")" "$(basename "$ZIP")" \
    > "SHA256SUMS-macos-${ARCH}.txt"
)

echo "$APP"
echo "$DMG"
echo "$ZIP"
