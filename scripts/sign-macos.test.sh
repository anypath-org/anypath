#!/usr/bin/env bash
# On a macOS virtual machine: does a permission survive an update? Installs
# version 1 of a small app, records screen recording as allowed for its
# signature, replaces it with version 2 and asks the system again, also from
# a program two processes below the app, as native plugins run. Writes the
# system's permission database, so never run it on your own Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
test "${GITHUB_ACTIONS:-}" = true
work=$(mktemp -d)
db="/Library/Application Support/com.apple.TCC/TCC.db"
sw_vers
cat > "$work/probe.c" <<'C'
#include <CoreGraphics/CoreGraphics.h>
#include <libgen.h>
#include <spawn.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
extern char **environ;
// app: probe (opened by the system) -> agent -> program, each a file.
int main(int argc, char **argv) {
  char dir[1024], next[1100], out[1100];
  strlcpy(dir, argv[0], sizeof dir);
  strlcpy(dir, dirname(dir), sizeof dir);
  const char *me = strrchr(argv[0], '/') + 1;
  const char *child = !strcmp(me, "Probe") ? "agent" : !strcmp(me, "agent") ? "program" : 0;
  if (child) {
    snprintf(next, sizeof next, "%s/%s", dir, child);
    char *args[] = {next, 0};
    pid_t pid;
    if (!posix_spawn(&pid, next, 0, 0, args, environ)) waitpid(pid, 0, 0);
  }
  snprintf(out, sizeof out, "/tmp/probe-%s", me);
  FILE *f = fopen(out, "w");
  fprintf(f, "%d", CGPreflightScreenCaptureAccess());
  fclose(f);
  return VERSION * 0;
}
C
# app <kind> <version>: puts the app at one place, as an update does.
app() {
  local id="org.anypath.probe.$1" at="$work/$1/Probe.app"
  rm -rf "$at"
  mkdir -p "$at/Contents/MacOS"
  cat > "$at/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>$id</string><key>CFBundleName</key><string>Probe</string><key>CFBundleExecutable</key><string>Probe</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>$2</string><key>LSUIElement</key><true/></dict></plist>
P
  clang -DVERSION="$2" -framework CoreGraphics "$work/probe.c" -o "$at/Contents/MacOS/Probe"
  cp "$at/Contents/MacOS/Probe" "$at/Contents/MacOS/agent"
  cp "$at/Contents/MacOS/Probe" "$at/Contents/MacOS/program"
  # Plugin programs keep their ad-hoc signature, new with each version.
  codesign --force --sign - --identifier "program-$1-$2" "$at/Contents/MacOS/program"
  if [[ $1 = own ]]; then
    bash scripts/sign-macos.sh "$id.agent" "$at/Contents/MacOS/agent" "$id" "$at"
  else
    codesign --force --sign - "$at/Contents/MacOS/agent"
    codesign --force --sign - "$at"
  fi
  codesign --verify --deep --strict "$at"
}
allow() {
  local id="org.anypath.probe.$1"
  codesign -d -r- "$work/$1/Probe.app" 2>/dev/null | sed 's/^# //; s/^designated => //' > "$work/rule"
  cat "$work/rule"
  csreq -r "$work/rule" -b "$work/rule.bin"
  sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, csreq, indirect_object_identifier, flags) VALUES ('kTCCServiceScreenCapture', '$id', 0, 2, 4, 1, X'$(xxd -p "$work/rule.bin" | tr -d '\n')', 'UNUSED', 0);"
  sudo pkill -x tccd || true
  sleep 2
}
# check <kind> <name> <expected>: the app and the program below it.
check() {
  rm -f /tmp/probe-*
  # The app writes its answer last. open -W fails when it ends too soon.
  open -n "$work/$1/Probe.app"
  for _ in {1..100}; do [[ -s /tmp/probe-Probe ]] && break; sleep 0.1; done
  local got
  got="$(cat /tmp/probe-Probe)$(cat /tmp/probe-agent)$(cat /tmp/probe-program)"
  echo "$1 $2: app, agent, program = $got (expected $3)"
  [[ "$got" = "$3" ]] || failed=1
}
failed=0
for kind in own adhoc; do
  app $kind 1
  check $kind "before allowing" 000
  allow $kind
  check $kind "allowed" 111
  app $kind 2
  if [[ $kind = own ]]; then check $kind "updated" 111; else check $kind "updated" 000; fi
done
exit $failed
