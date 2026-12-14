#!/bin/sh
# Checks that the published download (site/download/sophr-extension.zip) holds exactly the extension source in this
# commit: same files, same bytes. Fails when someone changes extension/ without running scripts/pack.sh.
set -e
cd "$(dirname "$0")/.."
zip=site/download/sophr-extension.zip
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/zip" "$tmp/src"
unzip -q "$zip" -d "$tmp/zip"
cp -R extension/manifest.json extension/background.js extension/icons extension/src extension/ui "$tmp/src/"
cp extension/README.md "$tmp/src/README.md"
if diff -r "$tmp/src" "$tmp/zip" > "$tmp/diff"; then
  echo "download matches the extension source ($(find "$tmp/zip" -type f | wc -l | tr -d ' ') files)"
else
  cat "$tmp/diff" >&2
  echo "site/download/sophr-extension.zip is out of date: run sh scripts/pack.sh" >&2
  exit 1
fi
