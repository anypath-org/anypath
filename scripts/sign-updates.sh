#!/usr/bin/env bash
# Signing host only. Collect the seven update packages of this version from the
# given directories, sign the six built by CI and write the channel manifest to
# bin/updates/X.Y.Z/. Windows x64 is taken signed from bin/windows/X.Y.Z/.
# Usage: bash scripts/sign-updates.sh <dir>...   e.g. "$raw" "$stage"
set -euo pipefail
cd "$(dirname "$0")/.."
(($#)) || { echo "请指定存放构建产物的目录" >&2; exit 1; }
key="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.config/anypath/anypath.key}"
test -f "$key" || { echo "请为 TAURI_SIGNING_PRIVATE_KEY 指定签名私钥路径" >&2; exit 1; }
version=$(node -p "require('./package.json').version")
out="bin/updates/$version"
test ! -e "$out" || { echo "$out 已存在，请换用新目录或先移走旧产物" >&2; exit 1; }
tmp=$(mktemp -d bin/.updates.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
x64="bin/windows/$version/AnyPath_${version}_x64-setup.exe"
cp "$x64" "$x64.sig" "$x64.sha256" "$tmp/"
for name in $(node --input-type=module -e '
  import { targets, packageName } from "./scripts/update-release.mjs";
  console.log(targets.slice(1).map((t) => packageName(t, process.argv[1])).join("\n"));
' "$version"); do
  found=$(find "$@" -type f -name "$name" | sort -u)
  test "$(grep -c . <<<"$found")" = 1 || { echo "需要恰好一个 $name，找到：${found:-无}" >&2; exit 1; }
  cp "$found" "$tmp/$name"
  # The CLI would also read these variables as an inline key.
  (cd web && env -u TAURI_SIGNING_PRIVATE_KEY -u TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
    npx tauri signer sign -f "$key" -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" \
    --app-version "$version" "$OLDPWD/$tmp/$name" >/dev/null)
done
node scripts/update-release.mjs "$tmp"
mkdir -p bin/updates
mv "$tmp" "$out"
trap - EXIT
(cd "$out" && sha256sum AnyPath* > SHA256SUMS.txt)
echo "更新包与清单已写入 $out"
