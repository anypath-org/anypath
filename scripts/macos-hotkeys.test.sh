#!/usr/bin/env bash
# Whether global hotkeys arrive while a menu is open, see macos-hotkeys.swift.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'kill $(jobs -p) 2>/dev/null || true; pkill -f "$work" || true' EXIT
sw_vers -productVersion
swiftc macos-hotkeys.swift -o "$work/keys"
# An app of its own, so it does not inherit the permissions of the runner.
app="$work/Listen.app/Contents"
mkdir -p "$app/MacOS"
cp "$work/keys" "$app/MacOS/Listen"
cat > "$app/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.anypath.test.listen</string>
<key>CFBundleExecutable</key><string>Listen</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
P
codesign -s - -f "$work/Listen.app"
listen() { open -n --stdout "$work/$1.log" --stderr "$work/$1.log" "$work/Listen.app" --args listen ${2:-}; }

listen other
sleep 3
"$work/keys" press
sleep 1
"$work/keys" menu > "$work/menu.log" &
sleep 3
"$work/keys" windows
"$work/keys" press
sleep 2
cat "$work/menu.log"
kill %1
sleep 1
echo "== menu of another program"; cat "$work/other.log"
pkill -f Listen.app; sleep 1
listen own menu
sleep 4
"$work/keys" press
sleep 2
echo "== own menu"; cat "$work/own.log"
