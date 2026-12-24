#!/bin/sh
# Put the committed app/ folder online at https://mofongo.github.io/screenbirds/
set -e
cd "$(dirname "$0")"
git push origin main
git push --force origin "$(git subtree split --prefix app main):refs/heads/gh-pages"
