#!/bin/sh
# Builds the download: only what Chrome needs to load the extension (no tests, tools or data).
# manifest.json sits at the zip's root, so unzipping (Finder, Windows "Extract All") gives one sophr-extension
# folder with manifest.json directly inside: the folder people pick in Load unpacked. Also builds dist/sophr-webstore-<version>.zip for the Chrome Web Store, which wants manifest.json at the zip's root.
set -e
cd "$(dirname "$0")/.."
out=site/download/sophr-extension.zip
mkdir -p site/download
rm -f "$out"
tmp=$(mktemp -d)
mkdir -p "$tmp/sophr"
cp -R extension/manifest.json extension/background.js extension/icons extension/src extension/ui "$tmp/sophr/"
cp extension/README.md "$tmp/sophr/README.md"
if grep -rEq 'CG-[A-Za-z0-9]{10,}' "$tmp/sophr"; then echo "refusing to pack: looks like an API key" >&2; exit 1; fi
(cd "$tmp/sophr" && zip -qr -X - .) > "$out"
version=$(python3 -c "import json; print(json.load(open('extension/manifest.json'))['version'])")
store=dist/sophr-webstore-$version.zip
mkdir -p dist
rm -f "$store"
rm "$tmp/sophr/README.md"
(cd "$tmp/sophr" && zip -qr -X - .) > "$store"
rm -rf "$tmp"
ls -l "$out" "$store"
