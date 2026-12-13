#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:?dev or smoke}
export LISTEN=127.0.0.1:8080 AGENT_LISTEN=127.0.0.1:8091 AGENT_URL=http://127.0.0.1:8091
export WEB_DIR=web/dist VITE_SERVER_URL=""
tmp=$(mktemp -d)
pg="anypath-smoke-$$"
cleanup() {
  if [[ -n ${agent_pid:-} ]]; then kill "$agent_pid" || true; fi
  if [[ -n ${server_pid:-} ]]; then kill "$server_pid" || true; fi
  if [[ ${ANYPATH_SQLITE:-0} != 1 ]]; then docker stop "$pg" >/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
export AGENT_KEY=$(openssl rand -hex 32) ADMIN_KEY=$(openssl rand -hex 32) WRITE_KEY=$(openssl rand -hex 32)
export ADMIN_USERNAME=admin
TEST_PASSWORD=$(openssl rand -hex 18)
ADMIN_PASSWORD_HASH=$(printf %s "$TEST_PASSWORD" | node scripts/password-hash.mjs)
export ADMIN_PASSWORD_HASH
export REMOTE="$tmp/cloud" AUTO_FOLDER=自动下载 DOWNLOAD_DIR="$tmp/local" LOCAL_HTTP=1
mkdir -p "$REMOTE/$AUTO_FOLDER" "$DOWNLOAD_DIR"
cp web/src-tauri/icons/128x128.png "$REMOTE/测试 图片.png"
echo hello > "$REMOTE/$AUTO_FOLDER/自动.txt"
password=$(openssl rand -hex 24)
unset WORKSPACES_FILE SQLITE_PATH DATABASE_URL ANYPATH_SIDECAR
if [[ ${ANYPATH_SQLITE:-0} == 1 ]]; then
  export SQLITE_PATH="$tmp/test.db"
else
docker run --rm -d --name "$pg" -e POSTGRES_PASSWORD="$password" -p 127.0.0.1:55439:5432 postgres:17-alpine
export DATABASE_URL="postgres://postgres:$password@127.0.0.1:55439/postgres?sslmode=disable"
fi
go build -o "$tmp/server" ./cmd/server
go build -o "$tmp/agent" ./cmd/agent
(cd web && npm run build)
if [[ ${ANYPATH_SQLITE:-0} != 1 ]]; then
for i in {1..40}; do docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres && break; sleep 1; done
fi
"$tmp/server" & server_pid=$!
if [[ ${ANYPATH_LEGACY:-0} != 1 ]]; then export SERVER_URL=http://127.0.0.1:8080; else unset SERVER_URL; fi
start_sidecar() {
  pipe_key="$AGENT_KEY"
  if [[ ${ANYPATH_TEST_PAIR:-0} == 1 ]]; then
    pipe_key=$(openssl rand -hex 32)
    ANYPATH_TEST_CHALLENGE=$(printf '%s' "$pipe_key" | openssl dgst -sha256 -r | cut -d' ' -f1)
    export ANYPATH_TEST_CHALLENGE
  fi
  env -u AGENT_KEY ANYPATH_SIDECAR=1 ANYPATH_PAIR="${ANYPATH_TEST_PAIR:-0}" "$tmp/agent" <"$tmp/pipe" & agent_pid=$!
  exec 3>"$tmp/pipe"
  printf '%s\n' "$pipe_key" >&3
}
stop_sidecar() {
  exec 3>&-
  for i in {1..40}; do kill -0 "$agent_pid" 2>/dev/null || break; sleep 0.1; done
  if kill -0 "$agent_pid" 2>/dev/null; then echo "设备未随父进程退出"; exit 1; fi
  wait "$agent_pid"
  unset agent_pid
}
if [[ ${ANYPATH_TEST_SIDECAR:-0} == 1 ]]; then
  mkfifo "$tmp/pipe"
  start_sidecar
else
  "$tmp/agent" & agent_pid=$!
fi
sleep 1
kill -0 "$agent_pid" "$server_pid"
curl -fsS -H "Authorization: Bearer $WRITE_KEY" -d '{"摘要":"测试数据"}' http://127.0.0.1:8080/api/records/news
if [[ "$mode" == dev ]]; then
  printf 'Local development http://127.0.0.1:8080/\nTemporary login: %s / %s\n' "$ADMIN_USERNAME" "$TEST_PASSWORD"
  wait "$server_pid"
  exit
fi
TEST_PASSWORD="$TEST_PASSWORD" node web/smoke.mjs
diff -r "$REMOTE/$AUTO_FOLDER" "$DOWNLOAD_DIR/$AUTO_FOLDER"
cmp "$REMOTE/测试 图片.png" "$DOWNLOAD_DIR/测试 图片.png"
if [[ ${ANYPATH_NATIVE_SMOKE:-0} == 1 ]]; then
  # Browser logout revokes its pairing. Give the native session a fresh
  # sidecar and challenge, independent of compilation and reconnect timing.
  if [[ ${ANYPATH_TEST_SIDECAR:-0} == 1 && ${ANYPATH_TEST_PAIR:-0} == 1 ]]; then
    stop_sidecar
    start_sidecar
  fi
  echo native > "$REMOTE/native check.txt"
  TEST_PASSWORD="$TEST_PASSWORD" cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-space native_smoke -- --ignored
  cmp "$REMOTE/native check.txt" "$DOWNLOAD_DIR/native check.txt"
fi

if [[ ${ANYPATH_TEST_SIDECAR:-0} == 1 ]]; then
  stop_sidecar
  echo "Device lifecycle passed"
fi
