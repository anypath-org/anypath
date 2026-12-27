#!/usr/bin/env bash
# Publish verified update packages from bin/updates/X.Y.Z (scripts/sign-updates.sh).
# Every platform has its own manifest <target>.json; TARGETS (manifest keys,
# space separated, default all) selects the platforms to publish. Each release
# only goes to the channel of its version; a stable one needs a beta of the
# same code on every platform first (scripts/beta-first.mjs). latest.json, read
# by clients up to 1.0.10-beta.4 and custom sources, moves once all platforms
# share a version. Run it on the commit the packages were built from.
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
mapfile -t targets < <(node --input-type=module -e '
  import { selected } from "./scripts/update-release.mjs";
  console.log(selected().join("\n"));
')
name() {
  node --input-type=module -e '
    import { packageName } from "./scripts/update-release.mjs";
    console.log(packageName(process.argv[1], process.argv[2]));
  ' "$1" "$version"
}
# Re-verify every signature, its bound version and the manifests.
node scripts/update-release.mjs "$src" check
node scripts/beta-first.mjs "$root" "${targets[@]}"
commit=$(git rev-parse HEAD)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# switch <file> <dir> <name>: replace a manifest atomically and read it back.
switch() {
  $sudo install -m 644 "$1" "$2/.$3-$$"
  $sudo mv -Tf "$2/.$3-$$" "$2/$3"
}

# publish <dir> <channel>: upload, verify, then switch each manifest.
publish() {
  local dir="$root/$1" base="$url/$1" made="$work/$1" target file previous
  $sudo install -d -m 755 "$dir"
  mkdir -p "$made/seed"
  # Directories from before per-platform releases only have latest.json.
  node scripts/update-release.mjs seed "$dir" "$made/seed"
  for file in "$made/seed"/*.json; do
    test -e "$file" || continue
    switch "$file" "$dir" "$(basename "$file")"
    echo "$base/$(basename "$file") 由合并清单生成"
  done
  node scripts/update-release.mjs manifests "$src" "$2" "$made"
  for target in "${targets[@]}"; do
    if [[ -f "$dir/$target.json" ]]; then
      previous=$(node -p "require('$dir/$target.json').version")
      if ! node scripts/release-version.mjs newer "$version" "$previous"; then
        echo "$1 的 $target 已有 $previous，请先提高版本号" >&2
        exit 1
      fi
    fi
    file=$(name "$target")
    $sudo install -m 644 "$src/$file" "$dir/$file"
    $sudo install -m 644 "$src/$file.sig" "$dir/$file.sig"
    curl -fsS "$base/$file" | cmp - "$src/$file"
    if [[ "$target" == windows-x86_64 ]]; then
      $sudo install -m 644 "$src/$x64.sha256" "$dir/$x64.sha256"
      $sudo ln -s "$x64" "$dir/.current-$$"
      $sudo mv -Tf "$dir/.current-$$" "$dir/AnyPath-setup.exe"
    fi
    # What a stable release is compared with, see scripts/beta-first.mjs.
    if [[ "$2" == beta ]]; then
      echo "$commit" > "$made/$target.commit"
      switch "$made/$target.commit" "$dir" "$target.commit"
    fi
    switch "$made/$target.json" "$dir" "$target.json"
    curl -fsS "$base/$target.json" | cmp - "$made/$target.json"
    echo "$base/$target.json → $version"
  done
  node scripts/update-release.mjs combine "$dir" "$made/latest.json"
  if [[ -f "$made/latest.json" ]]; then
    switch "$made/latest.json" "$dir" latest.json
    curl -fsS "$base/latest.json" | cmp - "$made/latest.json"
    echo "$base/latest.json → $(node -p "require('$made/latest.json').version")"
  else
    echo "$base/latest.json 保持不变，各平台版本尚未一致"
  fi
}

if [[ "$channel" == beta ]]; then
  publish windows-beta beta
else
  publish windows stable
fi
