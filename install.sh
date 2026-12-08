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

# npm link needs a writable global npm folder; on many Macs (Node from nodejs.org, work machines) it's owned by
# root. Then: a link in ~/.local/bin, added to the shell's PATH. No admin rights needed either way.
newpath=""
if ! npm link >/dev/null 2>&1 || ! command -v drawpad >/dev/null; then
  mkdir -p "$HOME/.local/bin"
  ln -sf "$PWD/bin/drawpad.js" "$HOME/.local/bin/drawpad"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) case "$SHELL" in   # the file a new terminal window reads
         */bash) [ "$(uname)" = Darwin ] && rc="$HOME/.bash_profile" || rc="$HOME/.bashrc" ;;
         *) rc="$HOME/.zshrc" ;;
       esac
       grep -qs '.local/bin' "$rc" || echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$rc"
       export PATH="$HOME/.local/bin:$PATH"; newpath="$rc" ;;
  esac
fi
command -v drawpad >/dev/null || { echo "Couldn't put drawpad on your PATH. Run it as: $PWD/bin/drawpad.js"; exit 1; }
drawpad setup "$@"
[ -n "$newpath" ] && echo "Open a new terminal window (drawpad was added to your PATH in $newpath)."
exit 0
