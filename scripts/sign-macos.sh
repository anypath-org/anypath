#!/usr/bin/env bash
# Signs macOS code with AnyPath's own certificate, until there is a Developer
# ID: sign-macos.sh <identifier> <path> [<identifier> <path>...], inner code
# first. macOS records permissions by the certificate, so they survive
# updates, which an ad-hoc signature does not offer. Gatekeeper still warns.
#
# MACOS_SIGN_P12 (base64) and MACOS_SIGN_PASSWORD hold the certificate. Without
# them the code is signed ad hoc, which the official repository refuses.
set -euo pipefail
# SHA-1 of the certificate, public. Changing it costs users their permissions.
leaf=0661765E09309711A57158ECC80B64B733FE032C
if [[ -z "${MACOS_SIGN_P12:-}" ]]; then
  if [[ "${GITHUB_REPOSITORY:-}" = anypath-org/anypath ]]; then
    echo "MACOS_SIGN_P12 is missing" >&2
    exit 1
  fi
  while (($#)); do
    codesign --force --sign - --identifier "$1" "$2"
    shift 2
  done
  exit
fi
work=$(mktemp -d)
keychain="$work/sign.keychain-db"
before=()
while read -r line; do before+=("$(xargs <<<"$line")"); done < <(security list-keychains -d user)
trap 'security list-keychains -d user -s "${before[@]}"; security delete-keychain "$keychain"; rm -rf "$work"' EXIT
base64 --decode <<<"$MACOS_SIGN_P12" > "$work/sign.p12"
pass=$(openssl rand -hex 16)
security create-keychain -p "$pass" "$keychain"
security unlock-keychain -p "$pass" "$keychain"
security import "$work/sign.p12" -k "$keychain" -f pkcs12 -P "${MACOS_SIGN_PASSWORD:?}" -T /usr/bin/codesign >/dev/null
rm "$work/sign.p12"
security set-key-partition-list -S apple-tool:,apple: -s -k "$pass" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "${before[@]}"
while (($#)); do
  rule="identifier \"$1\" and certificate leaf = H\"$leaf\""
  codesign --force --sign "$leaf" --keychain "$keychain" --timestamp=none \
    --identifier "$1" --requirements "=designated => $rule" "$2"
  codesign --verify --strict --test-requirement "=$rule" "$2"
  shift 2
done
