#!/usr/bin/env bash
# Only run on the signing host. No keys or passwords in the artifact directory.
set -euo pipefail
cd "$(dirname "$0")/.."
input=${1:?provide the unsigned arm64 APK}
dest=${2:?provide the local output directory}
: "${ANYPATH_ANDROID_KEYSTORE:?set path to PKCS12 keystore}"
: "${ANYPATH_ANDROID_PASSWORD_FILE:?set path to keystore password file}"
signer=${APKSIGNER:-apksigner}
version=$(node -p "require('./web/package.json').version")
name="AnyPath-$version-Android-arm64"
test "$(basename "$input")" = "$name-unsigned.apk"
(cd "$(dirname "$input")" && sha256sum --check SHA256SUMS.txt)
mkdir -p "$dest"
tmp=$(mktemp -d "$dest/.android.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
"$signer" sign --ks "$ANYPATH_ANDROID_KEYSTORE" --ks-key-alias "${ANYPATH_ANDROID_ALIAS:-anypath}" \
  --ks-pass "file:$ANYPATH_ANDROID_PASSWORD_FILE" --v4-signing-enabled false \
  --out "$tmp/$name.apk" "$input"
"$signer" verify --verbose --print-certs "$tmp/$name.apk"
mv "$tmp/$name.apk" "$dest/$name.apk"
