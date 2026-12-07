#!/bin/bash
# DrawPad installer (macOS). Run from a clone of the repo:  ./install.sh
# Puts `drawpad` on the PATH (npm link: runs from this folder, so `drawpad update` = git pull here),
# then `drawpad setup` (skill for every agent, the optional DrawPad window, checks). ./install.sh --no-app: no window app.
set -e
cd "$(dirname "$0")"

need() { echo "DrawPad needs $1"; echo "  $2"; exit 1; }
command -v git >/dev/null || need "git" "xcode-select --install  (or brew install git)"
command -v node >/dev/null || need "Node 22.18 or newer" "https://nodejs.org (or: brew install node)"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' \
  || need "Node 22.18 or newer (you have $(node -v))" "https://nodejs.org (or: brew upgrade node)"

npm link >/dev/null 2>&1 || { echo "npm link failed; try: sudo npm link"; exit 1; }
command -v drawpad >/dev/null || { echo "drawpad is not on your PATH (check npm prefix -g)"; exit 1; }
drawpad setup "$@"
