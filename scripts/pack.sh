#!/bin/sh
# Builds the download: only what Chrome needs to load the extension (no tests, tools or data).
set -e
cd "$(dirname "$0")/.."
out=site/download/tilt-extension.zip
mkdir -p site/download
rm -f "$out"
tmp=$(mktemp -d)
mkdir -p "$tmp/tilt"
cp -R extension/manifest.json extension/background.js extension/icons extension/src extension/ui "$tmp/tilt/"
cp extension/README.md "$tmp/tilt/README.md"
if grep -rEq 'CG-[A-Za-z0-9]{10,}' "$tmp/tilt"; then echo "refusing to pack: looks like an API key" >&2; exit 1; fi
(cd "$tmp" && zip -qr -X - tilt) > "$out"
rm -rf "$tmp"
ls -l "$out"
