#!/bin/sh
# Copies the extension's UI and core into the site, so the landing page and the replay demo use the
# exact files that ship in the extension. Vercel runs this before serving site/.
set -e
cd "$(dirname "$0")/.."
rm -rf site/app
mkdir -p site/app
cp -R extension/ui extension/src extension/icons site/app/
mkdir -p site/app/test
cp extension/test/chrome-stub.js extension/test/fake-wallet.js site/app/test/   # for site/try.html
cp extension/icons/128.png site/assets/icon-128.png
test -f site/download/sophr-extension.zip || { echo "site/download/sophr-extension.zip is missing: run scripts/pack.sh" >&2; exit 1; }
echo "site/app ready"
