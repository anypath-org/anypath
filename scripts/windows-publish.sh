#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/version.mjs
if grep -q '\.invalid/' web/src-tauri/tauri.windows.conf.json; then echo "请先配置发行域名"; exit 1; fi
version=$(node -p "require('./package.json').version")
src="bin/windows/$version"
name="AnyPath_${version}_x64-setup.exe"
dst=/var/www/anypath/updates/windows/community
node scripts/windows-release.test.mjs "$src/$name"
node scripts/windows-release.mjs "$src/$name"
sudo install -d -m 755 "$dst"
if [[ -f "$dst/latest.json" ]]; then
  previous=$(node -p "require('$dst/latest.json').version")
  if [[ "$previous" == "$version" || "$(printf '%s\n' "$previous" "$version" | sort -V | tail -1)" != "$version" ]]; then
    echo "线上已有 $previous，请先提高版本号" >&2
    exit 1
  fi
fi
for file in "$name" "$name.sig" "$name.sha256"; do
  sudo install -m 644 "$src/$file" "$dst/$file"
done
base=https://releases.anypath.org/updates/windows/community
curl -fsS "$base/$name" | cmp - "$src/$name"
sudo ln -s "$name" "$dst/.current-$$"
sudo mv -Tf "$dst/.current-$$" "$dst/AnyPath-setup.exe"
sudo install -m 644 "$src/latest.json" "$dst/.manifest-$$"
sudo mv -Tf "$dst/.manifest-$$" "$dst/latest.json"
curl -fsS "$base/latest.json" | cmp - "$src/latest.json"
echo "$base/AnyPath-setup.exe"
