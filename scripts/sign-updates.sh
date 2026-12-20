#!/usr/bin/env bash
# Signing host only. Collect the update packages of this version from the given
# directories, sign those built by CI and write their manifests to
# bin/updates/X.Y.Z/. Windows x64 comes unsigned from CI like the others, or
# already signed from bin/windows/X.Y.Z/ when built here (windows-build.sh).
# TARGETS limits this to some platforms (manifest keys, space separated), so a
# platform can be released on its own; a later run adds the others.
# Usage: bash scripts/sign-updates.sh <dir>...   e.g. "$raw" "$stage"
set -euo pipefail
cd "$(dirname "$0")/.."
(($#)) || { echo "请指定存放构建产物的目录" >&2; exit 1; }
key="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.config/anypath/anypath.key}"
test -f "$key" || { echo "请为 TAURI_SIGNING_PRIVATE_KEY 指定签名私钥路径" >&2; exit 1; }
version=$(node -p "require('./package.json').version")
out="bin/updates/$version"
mapfile -t names < <(node --input-type=module -e '
  import { selected, packageName } from "./scripts/update-release.mjs";
  console.log(selected().map((t) => packageName(t, process.argv[1])).join("\n"));
' "$version")
for name in "${names[@]}"; do
  test ! -e "$out/$name" || { echo "$out/$name 已存在，请勿重复签名同一平台" >&2; exit 1; }
done
mkdir -p bin
tmp=$(mktemp -d bin/.updates.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
x64="AnyPath_${version}_x64-setup.exe"
for name in "${names[@]}"; do
  if [[ "$name" == "$x64" && -f "bin/windows/$version/$x64.sig" ]]; then
    cp "bin/windows/$version/$x64" "bin/windows/$version/$x64.sig" "bin/windows/$version/$x64.sha256" "$tmp/"
    continue
  fi
  found=$(find "$@" -type f -name "$name" | sort -u)
  test "$(grep -c . <<<"$found")" = 1 || { echo "需要恰好一个 $name，找到：${found:-无}" >&2; exit 1; }
  cp "$found" "$tmp/$name"
  # The CLI would also read these variables as an inline key.
  (cd web && env -u TAURI_SIGNING_PRIVATE_KEY -u TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
    pnpm exec tauri signer sign -f "$key" -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" \
    --app-version "$version" "$OLDPWD/$tmp/$name" >/dev/null)
  # The channel serves this checksum next to the Windows x64 installer.
  if [[ "$name" == "$x64" ]]; then (cd "$tmp" && sha256sum "$x64" > "$x64.sha256"); fi
done
node scripts/update-release.mjs "$tmp"
mkdir -p "$out"
mv "$tmp"/* "$out/"
# Once every platform is signed, verify them together and write latest.json.
complete=1
for name in $(TARGETS= node --input-type=module -e '
  import { targets, packageName } from "./scripts/update-release.mjs";
  console.log(targets.map((t) => packageName(t, process.argv[1])).join("\n"));
' "$version"); do
  test -f "$out/$name.sig" || complete=0
done
if ((complete)); then TARGETS= node scripts/update-release.mjs "$out" >/dev/null; fi
(cd "$out" && sha256sum AnyPath* > SHA256SUMS.txt)
echo "更新包与清单已写入 $out：${names[*]}"
