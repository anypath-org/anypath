#!/usr/bin/env bash
# Private build only. No update keys or publication commands; macOS clients
# are signed with the certificate of scripts/sign-macos.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./web/package.json').version")
test "$version" = "$(node -p "require('./web/src-tauri/tauri.conf.json').version")"
mkdir -p bin/client
dest="$PWD/bin/client/AnyPath-$version-$CLIENT"
bundle="web/src-tauri/target/$TRIPLE/release/bundle"
export RUSTFLAGS="--remap-path-prefix=$HOME=/build"
export VITE_ACCOUNTS_URL="${VITE_ACCOUNTS_URL-https://space.anypath.org}"
# Desktop clients ship the Go device node next to the main program.
agent() {
  local os arch
  case "$TRIPLE" in
    x86_64-*) arch=amd64 ;;
    aarch64-*) arch=arm64 ;;
  esac
  case "$TRIPLE" in
    *-apple-darwin) os=darwin ;;
    *-linux-gnu) os=linux ;;
    *-windows-*) os=windows ;;
  esac
  mkdir -p web/src-tauri/binaries
  GOOS=$os GOARCH=$arch CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "web/src-tauri/binaries/anypath-agent-$TRIPLE$1" ./cmd/agent
}
case "$CLIENT" in
  Agent)
    # Standalone device program for Linux servers, unsigned like the clients;
    # scripts/agent-release.sh signs and publishes it on the signing host.
    while read -r goarch name; do
      GOOS=linux GOARCH=$goarch CGO_ENABLED=0 go build -trimpath \
        -ldflags "-s -w -X main.version=$version" -o "bin/client/$name" ./cmd/agent
    done < <(node --input-type=module -e '
      import { agentTargets, agentName } from "./scripts/agent-release.mjs";
      for (const [t, v] of Object.entries(agentTargets))
        console.log(v.goarch, agentName(t, process.argv[1]));
    ' "$version")
    test "$("bin/client/anypath-agent-$version-linux-x64" version)" = "$version"
    ;;
  macOS-*)
    agent ""
    pnpm --dir web run tauri build --ci --target "$TRIPLE" --bundles app --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
    app="$bundle/macos/AnyPath.app"
    arch=x86_64
    if [[ "$CLIENT" = macOS-arm64 ]]; then arch=arm64; fi
    main=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
    lipo "$app/Contents/MacOS/$main" -verify_arch "$arch"
    lipo "$app/Contents/MacOS/anypath-agent" -verify_arch "$arch"
    bash scripts/sign-macos.sh org.anypath.agent "$app/Contents/MacOS/anypath-agent" org.anypath.app "$app"
    codesign --verify --deep --strict "$app"
    stage=$(mktemp -d)
    ditto "$app" "$stage/AnyPath.app"
    ln -s /Applications "$stage/Applications"
    hdiutil create -quiet -volname AnyPath -fs HFS+ -srcfolder "$stage" -format UDZO "$dest.dmg"
    hdiutil verify "$dest.dmg"
    # In-app update package, signed later on the release machine. The updater
    # expects AnyPath.app at the archive root, without AppleDouble files.
    COPYFILE_DISABLE=1 tar -C "$(dirname "$app")" -czf "$dest.app.tar.gz" AnyPath.app
    tar -tzf "$dest.app.tar.gz" > "$stage.list"
    test "$(head -1 "$stage.list")" = AnyPath.app/
    if grep -v '^AnyPath\.app/' "$stage.list" || grep -q '/\._' "$stage.list"; then exit 1; fi
    grep -qx "AnyPath.app/Contents/MacOS/$main" "$stage.list"
    rm "$stage.list"
    ;;
  Linux-*)
    agent ""
    pnpm --dir web run tauri build --ci --target "$TRIPLE" --bundles deb,appimage --config '{"mainBinaryName":"anypath"}'
    cp "$bundle"/deb/*.deb "$dest.deb"
    cp "$bundle"/appimage/*.AppImage "$dest.AppImage"
    bash scripts/deb-version.sh "$dest.deb" "$version"
    test "$(dpkg-deb -f "$dest.deb" Architecture)" = "$(dpkg --print-architecture)"
    dpkg-deb -c "$dest.deb" | tee "$dest.list"
    # Tauri lists usr/…; a beta DEB rebuilt by deb-version.sh lists ./usr/….
    grep -Eq ' (\./)?usr/bin/anypath-agent$' "$dest.list"
    rm "$dest.list"
    chmod +x "$dest.AppImage"
    "$dest.AppImage" --appimage-extract >/dev/null
    test -x squashfs-root/AppRun
    test -x squashfs-root/usr/bin/anypath-agent
    ;;
  Windows-x64)
    # Unsigned here; the signing host adds the update signature
    # (scripts/sign-updates.sh). Checks match scripts/windows-build.sh.
    agent .exe
    pnpm --dir web run tauri build --ci --target "$TRIPLE" --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'
    exe="$PWD/bin/client/AnyPath_${version}_x64-setup.exe"
    cp "$bundle"/nsis/AnyPath_"$version"_x64-setup.exe "$exe"
    7z t "$exe" >/dev/null
    files=$(7z l "$exe")
    grep -q 'anypath-agent.exe' <<<"$files"
    grep -Fq "$(node -p "require('./web/src-tauri/tauri.windows.conf.json').mainBinaryName").exe" <<<"$files"
    grep -q 'WebView2Loader.dll' <<<"$files"
    audit=$(mktemp -d)
    7z x -y "-o$audit" "$exe" >/dev/null
    python3 scripts/check-bundle.py "$audit"
    rm -rf "$audit"
    ;;
  Windows-arm64)
    export RUSTFLAGS="--remap-path-prefix=$(cygpath -w "$HOME")=/build"
    agent .exe
    pnpm --dir web run tauri build --ci --target "$TRIPLE" --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'
    cp "$bundle"/nsis/*.exe "$dest.exe"
    7z t "$dest.exe"
    ;;
  Android-arm64)
    export NDK_HOME="$ANDROID_NDK_LATEST_HOME"
    pnpm --dir web run tauri android init --ci --skip-targets-install
    app=web/src-tauri/gen/android/app
    cp -R web/src-tauri/brand/android/. "$app/src/main/res/"
    # Device node: Go library loaded by the app at runtime (src-tauri/src/node.rs).
    jni="$app/src/main/jniLibs/arm64-v8a"
    mkdir -p "$jni"
    GOOS=android GOARCH=arm64 CGO_ENABLED=1 CC="$NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang" \
      go build -buildmode=c-shared -trimpath -ldflags="-s -w -extldflags=-Wl,-soname,libanypathnode.so" -o "$jni/libanypathnode.so" ./cmd/anypath-android
    rm "$jni/libanypathnode.h"
    pnpm --dir web run tauri android build --ci --apk --target aarch64
    apk=$(find "$app/build/outputs/apk" -name '*release-unsigned.apk' -print -quit)
    test -s "$apk"
    unzip -l "$apk" | grep ' lib/arm64-v8a/libanypathnode.so$'
    tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V |tail -1)
    "$tools/zipalign" -P 16 -f 4 "$apk" "$dest-unsigned.apk"
    "$tools/aapt" dump badging "$dest-unsigned.apk" | grep -E '^(package|application-label:|native-code)'
    ;;
  *) echo "Unknown client"; exit 1 ;;
esac
(cd bin/client && node -e 'const fs=require("fs");for (const n of fs.readdirSync(".").filter(s=>/^(AnyPath[-_]|anypath-agent-)/.test(s)))console.log(require("crypto").createHash("sha256").update(fs.readFileSync(n)).digest("hex")+"  "+n)' > SHA256SUMS.txt)
