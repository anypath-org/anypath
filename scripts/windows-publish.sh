#!/usr/bin/env bash
# Publish the verified Windows x64 package. Stable releases go to the stable
# channel and, when newer, to the beta channel. Beta releases only go to beta.
# ANYPATH_UPDATES_ROOT, ANYPATH_UPDATES_URL and SUDO allow a local rehearsal.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/version.mjs
if grep -q '\.invalid/' web/src-tauri/tauri.windows.conf.json; then echo "请先配置发行域名"; exit 1; fi
version=$(node -p "require('./package.json').version")
channel=$(node scripts/release-version.mjs channel "$version")
src="bin/windows/$version"
name="AnyPath_${version}_x64-setup.exe"
root="${ANYPATH_UPDATES_ROOT:-/var/www/anypath/updates}"
url="${ANYPATH_UPDATES_URL:-https://releases.anypath.org/updates}"
sudo=${SUDO-sudo}
node scripts/windows-release.test.mjs "$src/$name"
node scripts/windows-release.mjs "$src/$name"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# publish <dir> <manifest> <strict>: upload, verify, then switch the manifest.
publish() {
  local dir="$root/$1" manifest=$2 strict=$3 base="$url/$1"
  $sudo install -d -m 755 "$dir"
  if [[ -f "$dir/latest.json" ]]; then
    local previous
    previous=$(node -p "require('$dir/latest.json').version")
    if ! node scripts/release-version.mjs newer "$version" "$previous"; then
      if [[ "$strict" == strict ]]; then
        echo "$1 已有 $previous，请先提高版本号" >&2
        exit 1
      fi
      echo "$1 已有更高的 $previous，保留现有清单"
      return
    fi
  fi
  for file in "$name" "$name.sig" "$name.sha256"; do
    $sudo install -m 644 "$src/$file" "$dir/$file"
  done
  curl -fsS "$base/$name" | cmp - "$src/$name"
  $sudo ln -s "$name" "$dir/.current-$$"
  $sudo mv -Tf "$dir/.current-$$" "$dir/AnyPath-setup.exe"
  $sudo install -m 644 "$manifest" "$dir/.manifest-$$"
  $sudo mv -Tf "$dir/.manifest-$$" "$dir/latest.json"
  curl -fsS "$base/latest.json" | cmp - "$manifest"
  echo "$base/latest.json → $version"
}

if [[ "$channel" == beta ]]; then
  publish windows-beta "$src/latest.json" strict
else
  publish windows "$src/latest.json" strict
  sig=$(cat "$src/$name.sig")
  node --input-type=module -e '
    import { manifest } from "./scripts/windows-release.mjs";
    process.stdout.write(JSON.stringify(manifest(process.argv[1], process.argv[2], "beta"), null, 2) + "\n");
  ' "$version" "$sig" > "$work/beta.json"
  publish windows-beta "$work/beta.json" newer
fi
