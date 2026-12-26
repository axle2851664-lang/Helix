#!/bin/bash
# Run the shell's tests as a Windows program on Linux, under Wine.
#
#   apt-get install wine64 mingw-w64 xvfb
#   rustup target add x86_64-pc-windows-gnu
#   scripts/windows-tests.sh [test name]
#
# With VICTOR_WINE set, the live tests open Notepad, move the mouse, type,
# click, photograph the screen and stop. Wine does not describe what is inside
# a window and has no text recognition, so those two are only asked, not
# checked. On a real Windows: set VICTOR_WINE=1 and run `cargo test`, and keep
# your hands off the mouse for ten seconds.
set -u
cd "$(dirname "$0")/../src-tauri" || exit 1
WORK=$(mktemp -d)
WINE=$(ls /usr/lib/wine/wine64 /usr/bin/wine64 /usr/bin/wine 2>/dev/null | head -1)
SERVER=$(ls /usr/lib/wine/wineserver64 /usr/bin/wineserver 2>/dev/null | head -1)
[ -n "$WINE" ] || { echo "Wine is not installed."; exit 1; }

BUILT=$(cargo test --target x86_64-pc-windows-gnu --lib --no-run 2>&1) || { echo "$BUILT"; exit 1; }
PROGRAM=$(echo "$BUILT" | grep -oE 'target/[^ )]*victor_lib-[^ )]*\.exe' | tail -1)
cp -n target/x86_64-pc-windows-gnu/debug/WebView2Loader.dll "$(dirname "$PROGRAM")/" 2>/dev/null

Xvfb :77 -screen 0 1600x900x24 >/dev/null 2>&1 &
SCREEN=$!
# A clean environment: Wine aborts on some of what a shell carries around.
clean() { env -i HOME="$WORK" WINEPREFIX="$WORK/wine" PATH=/usr/bin:/bin DISPLAY=:77 WINEDEBUG=-all VICTOR_WINE=1 "$@"; }
clean timeout 60 "$WINE" cmd /c ver >/dev/null 2>&1
clean timeout -k 2 90 "$WINE" "$PROGRAM" --test-threads=1 "$@" >"$WORK/out" 2>&1 </dev/null
RESULT=$?
[ -n "$SERVER" ] && clean "$SERVER" -k >/dev/null 2>&1
kill "$SCREEN" 2>/dev/null
cat "$WORK/out"
rm -rf "$WORK"
exit $RESULT
