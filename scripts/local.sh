#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:?dev or smoke}
export LISTEN=127.0.0.1:8080
export WEB_DIR=web/dist VITE_SERVER_URL=""
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${server_pid:-} ]]; then kill "$server_pid" || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
export ADMIN_KEY=$(openssl rand -hex 32)
export ADMIN_USERNAME=admin LOCAL_HTTP=1
TEST_PASSWORD=$(openssl rand -hex 18)
ADMIN_PASSWORD_HASH=$(printf %s "$TEST_PASSWORD" | node scripts/password-hash.mjs)
export ADMIN_PASSWORD_HASH
unset WORKSPACES_FILE ACCOUNTS_DATABASE
go build -o "$tmp/server" ./cmd/server
(cd web && npm run build)
"$tmp/server" & server_pid=$!
sleep 1
kill -0 "$server_pid"
if [[ "$mode" == dev ]]; then
  printf 'Local development http://127.0.0.1:8080/\nTemporary login: %s / %s\n' "$ADMIN_USERNAME" "$TEST_PASSWORD"
  wait "$server_pid"
  exit
fi
TEST_PASSWORD="$TEST_PASSWORD" node web/smoke.mjs
if [[ ${ANYPATH_NATIVE_SMOKE:-0} == 1 ]]; then
  TEST_PASSWORD="$TEST_PASSWORD" cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-space native_smoke -- --ignored
fi
