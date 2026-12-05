#!/bin/sh
# Builds the download: only what Chrome needs to load the extension (no tests, tools or data).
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
(cd "$tmp" && zip -qr -X - sophr) > "$out"
rm -rf "$tmp"
ls -l "$out"
