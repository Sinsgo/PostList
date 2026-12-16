#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(node -p 'require("./package.json").version')
output="release/$version"
npm run build
./node_modules/.bin/electron-builder --mac dir --arm64 --publish never -c.electronDist=node_modules/electron/dist -c.directories.output="$output"
app="$output/mac-arm64/PostList.app"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
stage=$(mktemp -d "$TMPDIR/PostList-dmg.XXXXXX")
ditto "$app" "$stage/PostList.app"
ln -s /Applications "$stage/Applications"
out="release/PostList-$version-arm64.dmg"
hdiutil create -ov -volname PostList -srcfolder "$stage" -format UDZO "$out"
hdiutil verify "$out"
