#!/usr/bin/env bash
# Publish the verified update packages of every platform from bin/updates/X.Y.Z
# (scripts/sign-updates.sh). Stable releases go to the stable channel and, when
# newer, to the beta channel. Beta releases only go to beta.
# ANYPATH_UPDATES_ROOT, ANYPATH_UPDATES_URL and SUDO allow a local rehearsal.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/version.mjs
if grep -q '\.invalid/' web/src-tauri/tauri.windows.conf.json; then echo "请先配置发行域名"; exit 1; fi
version=$(node -p "require('./package.json').version")
channel=$(node scripts/release-version.mjs channel "$version")
src="bin/updates/$version"
root="${ANYPATH_UPDATES_ROOT:-/var/www/anypath/updates}"
url="${ANYPATH_UPDATES_URL:-https://releases.anypath.org/updates}"
sudo=${SUDO-sudo}
x64="AnyPath_${version}_x64-setup.exe"
mapfile -t names < <(node --input-type=module -e '
  import { targets, packageName } from "./scripts/update-release.mjs";
  console.log(targets.map((t) => packageName(t, process.argv[1])).join("\n"));
' "$version")
# Re-verify every signature and the bound version, regenerating the manifest.
cp "$src/latest.json" "$src/.latest.before"
node scripts/update-release.mjs "$src"
cmp "$src/latest.json" "$src/.latest.before"
rm "$src/.latest.before"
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
  for name in "${names[@]}"; do
    $sudo install -m 644 "$src/$name" "$dir/$name"
    $sudo install -m 644 "$src/$name.sig" "$dir/$name.sig"
    curl -fsS "$base/$name" | cmp - "$src/$name"
  done
  $sudo install -m 644 "$src/$x64.sha256" "$dir/$x64.sha256"
  $sudo ln -s "$x64" "$dir/.current-$$"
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
  node --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { manifest } from "./scripts/update-release.mjs";
    const stable = JSON.parse(readFileSync(process.argv[2]));
    const signatures = Object.fromEntries(
      Object.entries(stable.platforms).map(([k, v]) => [k, v.signature]),
    );
    process.stdout.write(JSON.stringify(manifest(process.argv[1], signatures, "beta"), null, 2) + "\n");
  ' "$version" "$src/latest.json" > "$work/beta.json"
  publish windows-beta "$work/beta.json" newer
fi
