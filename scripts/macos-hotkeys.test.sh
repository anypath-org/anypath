#!/usr/bin/env bash
# Whether global hotkeys arrive while a menu of the program itself is open,
# see macos-hotkeys.swift.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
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
# Pressed before, during and after the menu, which is open from 4 s to 7 s.
for how in plain pump raw; do
  open -n --stdout "$work/$how.log" --stderr "$work/$how.err" "$work/Listen.app" --args "$how"
  sleep 2.5; "$work/keys" press
  sleep 2.5; "$work/keys" press
  sleep 4; "$work/keys" press
  sleep 1
  pkill -x Listen || true
  echo "== $how"
  cat "$work/$how.log"
done
