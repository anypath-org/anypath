#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_PROFILE_RELEASE_STRIP=symbols
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=/build"
export PATH="$HOME/.cargo/bin:$PATH"
product=$(node -p "require('./web/src-tauri/tauri.conf.json').productName")
key=windows
if [[ "$product" == "AnyPath Community" ]]; then key=community; fi
export TAURI_SIGNING_PRIVATE_KEY="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.config/anypath/$key.key}"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
if [[ ! -f "$TAURI_SIGNING_PRIVATE_KEY" ]]; then
  echo "请为 TAURI_SIGNING_PRIVATE_KEY 指定已有签名私钥的路径" >&2
  exit 1
fi
node scripts/version.mjs
if grep -q '\.invalid/' web/src-tauri/tauri.windows.conf.json; then
  echo "请先通过 scripts/configure-release.mjs 配置自托管更新域名与公钥" >&2
  exit 1
fi
version=$(node -p "require('./package.json').version")
target=x86_64-pc-windows-gnu
mkdir -p web/src-tauri/binaries
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "web/src-tauri/binaries/anypath-agent-$target.exe" ./cmd/agent
(cd web && npm run tauri -- build --ci --target "$target" --bundles nsis)
file="web/src-tauri/target/$target/release/bundle/nsis/AnyPath_${version}_x64-setup.exe"
if [[ "$product" == "AnyPath Community" ]]; then
  built="$(dirname "$file")/${product}_${version}_x64-setup.exe"
  cp "$built" "$file"
  cp "$built.sig" "$file.sig"
fi
node scripts/windows-release.test.mjs "$file"
node scripts/windows-release.mjs "$file"
7z t "$file" >/dev/null
files=$(7z l "$file")
grep -q 'anypath-agent.exe' <<<"$files"
binary=$(node -p "require('./web/src-tauri/tauri.windows.conf.json').mainBinaryName")
grep -Fq "$binary.exe" <<<"$files"
grep -q 'WebView2Loader.dll' <<<"$files"
audit=$(mktemp -d)
trap 'rm -rf "$audit"' EXIT
7z x -y "-o$audit" "$file" >/dev/null
python3 scripts/check-bundle.py "$audit"
out="bin/windows/$version"
mkdir -p "$out"
cp "$file" "$file.sig" "$file.sha256" "$(dirname "$file")/latest.json" "$out/"
echo "Windows x64 产物已写入 $out"
