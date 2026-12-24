#!/bin/sh
# Package the app, install it on the TV and open it. Usage: ./deploy.sh [device]
set -e
cd "$(dirname "$0")"
TV="${1:-tv}"
rm -f dist/*.ipk
ares-package app -o dist
ares-install --device "$TV" dist/com.screenbirds.app_*_all.ipk
ares-launch --device "$TV" com.screenbirds.app
