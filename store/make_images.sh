#!/bin/sh
# Renders the Chrome Web Store images from store/frame.html with headless Chrome (store/shoot.js). Needs Google Chrome,
# python3 and Node 22+.
# usage (from the repo root): sh store/make_images.sh
set -e
cd "$(dirname "$0")/.."
PORT=$(python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1])")
python3 extension/tools/make_previews.py >/dev/null
python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/store/frame.html" || { echo "local server did not start" >&2; exit 1; }
mkdir -p store/images
node store/shoot.js "http://127.0.0.1:$PORT" store/images
