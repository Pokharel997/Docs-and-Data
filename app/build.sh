#!/bin/bash
# Builds "Docs & Data.app". Pass --install to copy it into /Applications (or ~/Applications) and register it,
# --universal for one app that runs on Apple silicon and Intel, --dmg to also make build/Docs & Data.dmg.
set -euo pipefail
cd "$(dirname "$0")"

NAME="Docs & Data"
APP="build/$NAME.app"
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

echo "→ Compiling"
if [[ " $* " == *" --universal "* ]]; then  # Apple silicon and Intel in one app (release builds)
  swiftc -O -target arm64-apple-macos13.3 -o build/DataDocs-arm64 main.swift
  swiftc -O -target x86_64-apple-macos13.3 -o build/DataDocs-x86_64 main.swift
  lipo -create build/DataDocs-arm64 build/DataDocs-x86_64 -output "$APP/Contents/MacOS/DataDocs"
else
  swiftc -O -target "$(uname -m)-apple-macos13.3" -o "$APP/Contents/MacOS/DataDocs" main.swift
fi

echo "→ Bundling resources"
cp Info.plist "$APP/Contents/"
cp ../web/*.html ../web/*.css ../web/*.js ../web/*.svg "$APP/Contents/Resources/web/"

echo "→ Icon (design/app-icon.png, made by design/make-logos.py + render-icon.py)"
cp ../design/app-icon.png build/icon.png
ICONSET=build/AppIcon.iconset && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s build/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) build/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

echo "→ Signing (ad-hoc)"
codesign --force --deep --sign - "$APP"

if [[ " $* " == *" --dmg "* ]]; then
  echo "→ Disk image"
  mkdir -p build/dmg && ditto "$APP" "build/dmg/$NAME.app" && ln -s /Applications build/dmg/Applications
  hdiutil create -quiet -volname "$NAME" -srcfolder build/dmg -ov -format UDZO "build/$NAME.dmg"
  echo "✓ build/$NAME.dmg"
fi

if [[ " $* " == *" --install "* ]]; then
  DEST=/Applications
  [[ -w $DEST ]] || DEST="$HOME/Applications"
  mkdir -p "$DEST"
  rm -rf "$DEST/$NAME.app" "$DEST/Data & Docs.app"  # also the app's previous name
  ditto "$APP" "$DEST/$NAME.app"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST/$NAME.app"
  echo "✓ Installed to $DEST/$NAME.app"
else
  echo "✓ Built $APP"
fi
