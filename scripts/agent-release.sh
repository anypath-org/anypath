#!/usr/bin/env bash
# Signing host only. Build the standalone device program of the current
# version for Linux x64 and arm64 from a clean checkout, sign it with the key
# of in-app updates and publish it to the update channel of its version
# (openspec/changes/agent-self-update). A stable release also goes to the beta
# channel when that is older. Programs are copied to the download site too.
# Usage: bash scripts/agent-release.sh [build|publish|all] [dir]   (default all)
# With [dir], build signs the unsigned programs that the Client packages
# workflow built (target Agent) instead of compiling them here.
# ANYPATH_UPDATES_ROOT, ANYPATH_UPDATES_URL, ANYPATH_CLIENTS_ROOT and SUDO
# allow a local rehearsal.
set -euo pipefail
cd "$(dirname "$0")/.."
step=${1:-all}
prebuilt=${2:-}
version=$(node -p "require('./package.json').version")
channel=$(node scripts/release-version.mjs channel "$version")
out="bin/agent-releases/$version"
root="${ANYPATH_UPDATES_ROOT:-/var/www/anypath/updates}"
clients="${ANYPATH_CLIENTS_ROOT:-/var/www/anypath/clients}"
sudo=${SUDO-sudo}
names() {
  node --input-type=module -e '
    import { agentTargets, agentName } from "./scripts/agent-release.mjs";
    for (const [t, v] of Object.entries(agentTargets))
      console.log(t, v.goarch, agentName(t, process.argv[1]));
  ' "$version"
}

if [[ $step == build || $step == all ]]; then
  test -z "$(git status --porcelain)" || { echo "工作区有未提交的改动，请在干净的提交上构建" >&2; exit 1; }
  test ! -e "$out" || { echo "$out 已存在，请勿重复构建同一版本" >&2; exit 1; }
  key="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.config/anypath/anypath.key}"
  test -f "$key" || { echo "请为 TAURI_SIGNING_PRIVATE_KEY 指定签名私钥路径" >&2; exit 1; }
  mkdir -p bin
  tmp=$(mktemp -d bin/.agent.XXXXXX)
  trap 'rm -rf "$tmp"' EXIT
  while read -r target goarch name; do
    if [[ -n $prebuilt ]]; then
      found=$(find "$prebuilt" -type f -name "$name" | sort -u)
      test "$(grep -c . <<<"$found")" = 1 || { echo "需要恰好一个 $name，找到：${found:-无}" >&2; exit 1; }
      cp "$found" "$tmp/$name"
    else
      GOOS=linux GOARCH=$goarch CGO_ENABLED=0 go build -trimpath \
        -ldflags "-s -w -X main.version=$version" -o "$tmp/$name" ./cmd/agent
    fi
    (cd web && env -u TAURI_SIGNING_PRIVATE_KEY -u TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
      pnpm exec tauri signer sign -f "$key" -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" \
      --app-version "$version" "$OLDPWD/$tmp/$name" >/dev/null)
  done < <(names)
  node scripts/agent-release.mjs check "$tmp"
  # The signature binds the version; the program must also report it.
  x64="$tmp/anypath-agent-$version-linux-x64"
  chmod +x "$x64"
  test "$("$x64" version)" = "$version" || { echo "设备程序报告的版本不是 $version" >&2; exit 1; }
  (cd "$tmp" && sha256sum anypath-agent-* | grep -v '\.sig$' > SHA256SUMS.txt)
  mkdir -p "$(dirname "$out")"
  mv "$tmp" "$out"
  trap - EXIT
  echo "设备程序已构建并签名：$out（提交 $(git rev-parse --short HEAD)）"
fi

if [[ $step == publish || $step == all ]]; then
  node scripts/agent-release.mjs check "$out"
  dirs=(windows-beta)
  if [[ $channel == stable ]]; then
    dirs=(windows)
    # The beta channel follows a stable release that is newer than its own.
    current=$(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).version)}catch{}' "$root/windows-beta/agent-linux-x86_64.json")
    if [[ -z $current ]] || node --input-type=module -e '
      import { compare } from "./scripts/release-version.mjs";
      process.exit(compare(process.argv[1], process.argv[2]) > 0 ? 0 : 1);
    ' "$version" "$current"; then dirs+=(windows-beta); fi
  fi
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  for dir in "${dirs[@]}"; do
    ch=stable; [[ $dir == windows-beta ]] && ch=beta
    mkdir -p "$work/$dir"
    node scripts/agent-release.mjs manifests "$out" "$ch" "$work/$dir"
    $sudo install -d -m 755 "$root/$dir"
    while read -r target goarch name; do
      $sudo install -m 644 "$out/$name" "$root/$dir/$name"
    done < <(names)
    # Programs first, then the manifests that point to them, each atomically.
    for m in "$work/$dir"/agent-*.json; do
      base=$(basename "$m")
      $sudo install -m 644 "$m" "$root/$dir/.$base-$$"
      $sudo mv -Tf "$root/$dir/.$base-$$" "$root/$dir/$base"
    done
    echo "已发布到 $dir"
  done
  $sudo install -d -m 755 "$clients/$version"
  while read -r target goarch name; do
    $sudo install -m 644 "$out/$name" "$clients/$version/$name"
  done < <(names)
  $sudo install -m 644 "$out/SHA256SUMS.txt" "$clients/$version/anypath-agent-SHA256SUMS.txt"
  for dir in "${dirs[@]}"; do
    ch=stable; [[ $dir == windows-beta ]] && ch=beta
    node scripts/agent-release.mjs verify "$ch"
  done
fi
