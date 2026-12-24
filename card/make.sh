#!/bin/sh
# Render card.html to app/preview.jpg. Needs Google Chrome and ImageMagick.
set -e
cd "$(dirname "$0")"
TMP="$(mktemp -d)"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --user-data-dir="$TMP/profile" \
  --allow-file-access-from-files --hide-scrollbars --window-size=1200,630 --virtual-time-budget=5000 \
  --screenshot="$TMP/card.png" "file://$PWD/card.html" 2>/dev/null
magick "$TMP/card.png" -quality 86 ../app/preview.jpg
rm -rf "$TMP"
