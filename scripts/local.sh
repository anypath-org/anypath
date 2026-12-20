#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:?dev or smoke}
# ANYPATH_PORT picks the port. Without it development prefers 8080 and smoke
# tests take any free port, so several worktrees can run side by side.
if [[ -z ${ANYPATH_PORT:-} ]]; then
  preferred=0
  if [[ "$mode" == dev ]]; then preferred=8080; fi
  ANYPATH_PORT=$(node -e '
    const net = require("node:net");
    const take = (port) => {
      const s = net.createServer();
      s.once("error", () => take(0));
      s.listen(port, "127.0.0.1", () => {
        console.log(s.address().port);
        s.close();
      });
    };
    take(Number(process.argv[1]));
  ' "$preferred")
fi
export ANYPATH_PORT LISTEN=127.0.0.1:$ANYPATH_PORT
export WEB_DIR=web/dist VITE_SERVER_URL=""
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${server_pid:-} ]]; then kill "$server_pid" || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
# A throwaway space in account mode without mail: the account is added on
# the command line, as on a self-hosted server.
unset WORKSPACES_FILE ADMIN_KEY ADMIN_USERNAME ADMIN_PASSWORD_HASH ANYPATH_CONFIG
unset SMTP_HOST SMTP_PORT SMTP_USERNAME SMTP_PASSWORD MAIL_FROM
unset MESH_CONTROL_URL MESH_API_URL MESH_API_KEY MESH_API_KEY_FILE DERP_MAP_FILE
export ACCOUNTS_DATABASE="$tmp/accounts.db" LOCAL_HTTP=1 NAME="本机测试空间"
export TEST_EMAIL=admin@example.org
TEST_PASSWORD=$(openssl rand -hex 18)
go build -o "$tmp/server" ./cmd/server
printf '%s\n' "$TEST_PASSWORD" | "$tmp/server" account add "$TEST_EMAIL"
(cd web && pnpm run build)
"$tmp/server" & server_pid=$!
# Wait until this server answers; it exits at once if the port was taken.
for _ in $(seq 50); do
  kill -0 "$server_pid"
  if curl -fs -o /dev/null "http://$LISTEN/workspace/info"; then break; fi
  sleep 0.2
done
kill -0 "$server_pid"
if [[ "$mode" == dev ]]; then
  printf 'Local development http://%s/\nTemporary login: %s / %s\n' "$LISTEN" "$TEST_EMAIL" "$TEST_PASSWORD"
  wait "$server_pid"
  exit
fi
TEST_PASSWORD="$TEST_PASSWORD" node web/smoke.mjs
if [[ ${ANYPATH_NATIVE_SMOKE:-0} == 1 ]]; then
  TEST_PASSWORD="$TEST_PASSWORD" cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-space native_smoke -- --ignored
  # Native plugins and device services: two simulated devices, the file
  # service from the plugins repository (ANYPATH_PLUGINS, default ../plugins).
  SERVER_BIN="$tmp/server" TEST_PASSWORD="$TEST_PASSWORD" node scripts/files-smoke.mjs
fi
