#!/usr/bin/env bash
set -euo pipefail
node "$(dirname "$0")/../web/update-notice.test.mjs"
exec bash "$(dirname "$0")/local.sh" smoke
