#!/bin/bash
# install.sh where `npm link` can't write (Node in a root-owned /usr/local, as on many work Macs):
# drawpad must still end up runnable from a new terminal, with no admin rights. Throwaway HOME; touches nothing real.
set -e
repo="$(cd "$(dirname "$0")/.." && pwd)"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
mkdir -p "$t/home" "$t/bin"
printf '#!/bin/sh\necho "npm error EACCES: permission denied" >&2\nexit 1\n' > "$t/bin/npm"; chmod +x "$t/bin/npm"
# zsh (the Mac default) when there is one, else bash (Linux runners), each with the file a new window reads.
if command -v zsh >/dev/null; then sh=zsh; rc=.zshrc; elif [ "$(uname)" = Darwin ]; then sh=bash; rc=.bash_profile; else sh=bash; rc=.bashrc; fi
run() { env -i HOME="$t/home" SHELL="/bin/$sh" PATH="$t/bin:$(dirname "$(command -v node)"):/usr/bin:/bin" bash "$repo/install.sh" --no-app; }
fail() { echo "FAIL $1"; exit 1; }
out="$(run 2>&1)" || { echo "$out"; fail "install.sh exited with an error"; }
[ -x "$t/home/.local/bin/drawpad" ] || fail "no ~/.local/bin/drawpad"
grep -q '.local/bin' "$t/home/$rc" || fail "PATH line not added to $rc"
echo "$out" | grep -q 'Open a new terminal' || fail "no 'open a new terminal' hint"
# A new terminal: PATH from the shell file only.
env -i HOME="$t/home" PATH="$(dirname "$(command -v node)"):/usr/bin:/bin" "$sh" -c "source ~/$rc; drawpad help" | grep -q 'drawpad' || fail "drawpad not runnable from a new terminal"
run >/dev/null 2>&1 || fail "second run failed"
[ "$(grep -c '.local/bin' "$t/home/$rc")" = 1 ] || fail "PATH line added twice"
echo "install without npm link: ok"
