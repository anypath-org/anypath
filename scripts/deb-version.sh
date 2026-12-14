#!/usr/bin/env bash
# dpkg treats "-" as a revision separator, so 1.0.9-beta.1 would sort above
# 1.0.9. Rewrite beta control versions as 1.0.9~beta.1 and verify the result.
set -euo pipefail
deb=$1
version=$2
want=${version/-beta./\~beta.}
if [[ "$(dpkg-deb -f "$deb" Version)" != "$want" ]]; then
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  dpkg-deb -R "$deb" "$work/pkg"
  sed -i "s/^Version: .*/Version: $want/" "$work/pkg/DEBIAN/control"
  dpkg-deb --root-owner-group -b "$work/pkg" "$work/out.deb" >/dev/null
  mv "$work/out.deb" "$deb"
fi
test "$(dpkg-deb -f "$deb" Version)" = "$want"
if [[ "$want" != "$version" ]]; then dpkg --compare-versions "$want" lt "${version%%-*}"; fi
echo "DEB 版本 $want"
