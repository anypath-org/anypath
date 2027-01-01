# AnyPath 客户端打包与发布规范

只要 Mac 安装包，按第 1 节准备，选第 2 节的 `macOS`，按第 3 节验收两个 DMG 及更新包即可。测试版选 `beta`，同时得到 Mac arm64 与 Windows x64。**只打包到此结束。** 第 4 至 6 节用于完整发行，其中第 5 节会改变公网下载和客户端更新。

## 1. 锁定版本与源码

使用主仓库根目录和 Bash。首次运行安装根目录和 Web 依赖。新版本先提高根 `package.json` 的 `version`，正式版用 `X.Y.Z`，测试版用 `X.Y.Z-beta.N`（N 为 1–98），执行 `pnpm run version:sync`。这会同步 Web、Tauri、Cargo 和 Cargo.lock，并由版本号生成 Android `versionCode` 与 macOS `bundleVersion`。仅复现已有版本时直接检查，避免修改版本。渠道规则见 [0007 正式与测试发行渠道](decisions/0007-release-channels.md)。

| 渠道 | 版本 | 应用内更新清单 | 推送 | 下载站索引 | GitHub Release |
| --- | --- | --- | --- | --- | --- |
| 正式 | `1.0.10` | 仅 `/updates/windows/` | 仅 `/ws/releases` | 仅 `clients/current` | 正式版 |
| 测试 | `1.0.10-beta.1` | 仅 `/updates/windows-beta/` | 仅 `/ws/releases/beta` | 仅 `clients/beta` | 预发布，不设为最新 |

两个渠道各发各的：选测试渠道的设备只收到测试版，选官方更新的只收到正式版。因此发正式版前，本次发布的每个平台（含服务器设备程序）都要先有同号、代码相同的测试版，紧急修复也一样。发布脚本用 [beta-first.mjs](../scripts/beta-first.mjs) 检查，不满足时不发布并列出原因。发布测试版时，每个平台清单旁会写入 `<清单名>.commit`，记录当前提交，所以要在构建所用的提交上运行发布脚本。比较时忽略版本号、文档、测试、服务端和发布脚本。测试渠道已有更高版本的测试版时不再要求。

正式版不复用测试包。测试通过后，在同一提交只把版本号改为 `X.Y.Z` 重新构建全部平台，再解包比较测试包与正式包，除版本号外应一致。

```bash
set -euo pipefail
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
node scripts/version.mjs
version=$(node -p 'require("./package.json").version')
git rev-parse HEAD
git status --short
```

同批产物使用相同的客户端源码。记录构建提交和 Actions 运行编号，确认本地没有未提交的构建输入。后续仅补清单和文档等发行材料时，核对与构建提交的差异。任何客户端或打包输入变化都要重新构建受影响的包。

执行 `pnpm run check`、`pnpm run platform:test`、`node scripts/client-release.test.mjs` 和 [集成测试](setup.md)。测试使用隔离目录、模拟网盘和测试凭据。主分支 verify 检查与 Client packages 打包是两个工作流。保留构建结果、签名检查和真机验收各自的记录。

## 2. 选择构建目标

[Client packages](../.github/workflows/packages.yml) 使用 Node.js 22、稳定版 Rust、对应 Rust target、`go.mod` 指定的 Go 和项目锁定的 Web 依赖。各平台安装包都附带账号设备程序（见 [0009 设备组网](decisions/0009-device-mesh.md)）：桌面端为与主程序同目录的 `anypath-agent`，Android 为 `lib/arm64-v8a/libanypathnode.so`。工作流设置 `CLIENT`、`TRIPLE` 后调用 [package-client.sh](../scripts/package-client.sh)。package-client.sh 与 windows-build.sh 默认设置 `VITE_ACCOUNTS_URL=https://space.anypath.org`，正式客户端启动即进入官方账号空间。每个任务独立生成 `bin/client/`，工件名为 `AnyPath-<目标>`，含 `SHA256SUMS.txt`，保留 7 天。

| 目标 | 环境 | Rust target | 产物 |
| --- | --- | --- | --- |
| macOS-x64 | macos-15 | x86_64-apple-darwin | Intel DMG、`.app.tar.gz` 更新包 |
| macOS-arm64 | macos-15 | aarch64-apple-darwin | Apple Silicon DMG、`.app.tar.gz` 更新包 |
| Linux-x64 | ubuntu-22.04 | x86_64-unknown-linux-gnu | DEB、AppImage |
| Linux-arm64 | ubuntu-22.04-arm | aarch64-unknown-linux-gnu | DEB、AppImage |
| Windows-x64 | ubuntu-24.04 | x86_64-pc-windows-gnu | NSIS EXE（MinGW 交叉编译） |
| Windows-arm64 | windows-latest | aarch64-pc-windows-msvc | NSIS EXE |
| Android-arm64 | ubuntu-24.04 | aarch64-linux-android | 已对齐的未签名 APK |
| Agent | ubuntu-24.04 | （Go，无 Rust） | 未签名的服务器设备程序 linux-x64 与 linux-arm64 |

CI 不接触更新私钥，所有更新包都在签名机签名（见「更新包签名」）。工作流按目标缓存 Rust 依赖的编译结果，并缓存 pnpm 与 Go 依赖；缓存只由 main 上的运行写入，本项目代码每次重新编译。依赖或工具链变化后首次构建会慢一些。

**手动构建**。在仓库 Actions → Client packages → Run workflow 选择已审查的分支和目标。也可用已登录的 GitHub CLI。下面按需选一条。

```bash
gh workflow run packages.yml --ref main -f target=beta
gh workflow run packages.yml --ref main -f target=macOS
gh workflow run packages.yml --ref main -f target=macOS-arm64
gh workflow run packages.yml --ref main -f target=all
```

选 `beta` 构建测试版默认的 macOS-arm64 与 Windows-x64；选 `macOS`、`Windows`、`Linux` 构建该系统的两种架构，也可选择表中任一单目标。选 `all` 会运行八个任务，得到九份安装包、两份 macOS 更新包和两个服务器设备程序；`Agent` 只构建设备程序。

**构建标签**。经授权推送 `build-vX.Y.Z` 也会启动全量构建。工作流按 `build-v*` 匹配，版本取自源码，推送前自行核对标签与版本相符。手动运行和构建标签选一种即可。

```bash
git tag "build-v$version"
git push origin "refs/tags/build-v$version"
```

**取回工件**。从运行列表选中对应编号，设置变量 `RUN_ID`。以下命令在 Linux 发行机执行。若只打单端，后续仅检查所选工件。重跑时用新目录，避免混入旧产物。

```bash
gh run list --workflow packages.yml --limit 10
gh run watch "${RUN_ID:?请设置构建运行编号}" --exit-status
test "$(gh run view "$RUN_ID" --json headSha --jq .headSha)" = "$(git rev-parse HEAD)"
work=$(mktemp -d)
raw="$work/raw"
stage="$work/stage"
mkdir -p "$raw" "$stage"
gh run download "$RUN_ID" --dir "$raw"
for dir in "$raw"/AnyPath-*; do
  (cd "$dir" && sha256sum --check SHA256SUMS.txt)
done
```

## 3. 各平台打包与验收

### macOS

GitHub 提供 macOS 构建机，从 Linux 发起任务无需本地 Mac。两个架构分别生成应用和磁盘镜像。若在装有 Xcode 工具链、Rust 和 Node.js 的 Mac 上复现，可在干净检出中执行以下 Apple Silicon 示例。Intel 将两项变量同时改为矩阵中的对应值。每个目标使用独立输出目录或干净检出。

```bash
export CLIENT=macOS-arm64 TRIPLE=aarch64-apple-darwin
export CARGO_PROFILE_RELEASE_STRIP=symbols CARGO_PROFILE_RELEASE_OPT_LEVEL=2
rustup target add "$TRIPLE"
pnpm --dir web install --frozen-lockfile
bash scripts/package-client.sh
```

1. 脚本先用 Go（`CGO_ENABLED=0`）交叉编译对应架构的设备程序到 `web/src-tauri/binaries/anypath-agent-$TRIPLE`，Tauri 经 `tauri.macos.conf.json` 的 `externalBin` 放入 `Contents/MacOS/anypath-agent` 并一同签名。Tauri 运行 Web 构建并将 `web/dist` 内置到 `AnyPath.app`。构建时先以 `signingIdentity: "-"` 临时签名，随后由 [sign-macos.sh](../scripts/sign-macos.sh) 换成自签名证书，见第 5 步。
2. 从 Info.plist 的 `CFBundleExecutable` 找到主程序。用 `lipo -verify_arch` 验证主程序和设备程序的架构，Intel 为 `x86_64`、Apple Silicon 为 `arm64`，用 `codesign --verify --deep --strict` 验证应用签名。
3. 用 `ditto` 复制应用，在暂存目录建立指向 `/Applications` 的链接。用 `hdiutil create` 生成 HFS+、UDZO 压缩的 DMG，再用 `hdiutil verify` 校验。
4. 用 `COPYFILE_DISABLE=1 tar` 把同一 `AnyPath.app` 打成 `AnyPath-X.Y.Z-macOS-<架构>.app.tar.gz`，作为应用内更新包。脚本检查归档根目录只有 `AnyPath.app`、不含 `._` 文件且包含主程序。更新签名在发行机生成，见第 4 节。
5. 解包复核应用标识 `org.anypath.app`、版本、架构和拖动安装布局。1.0.13-beta.4 起，在 Developer ID 证书下来前采用自签名证书（`AnyPath Self-Signed`，SHA-1 `0661765E…032C`，2046 年到期），未经 Apple 公证，首次打开仍会被系统拦截，下载页须说明这一点。系统按「应用标识加证书」记录权限，更新后权限保留；从临时签名换过来、以后换成 Developer ID 时各需重新授权一次。
   - 证书与口令在签名机 `~/.config/anypath/macos/`，同时是主仓库的 Actions 密钥 `MACOS_SIGN_P12`（base64）和 `MACOS_SIGN_PASSWORD`。丢失或更换证书会让用户重新授权。上游仓库缺少密钥时构建失败，其他环境退回临时签名。
   - 插件程序由 AnyPath 启动，录屏权限记在 AnyPath 名下，插件程序不必用这张证书签名。改动签名脚本后须通过 macOS signing 工作流，它在 macOS 15、26、27 虚拟机上核对更新后权限是否保留。

### Windows x64

默认由 CI 的 `Windows-x64` 任务构建：ubuntu-24.04 安装 MinGW-w64、NSIS 和 7-Zip，[package-client.sh](../scripts/package-client.sh) 用 Go 交叉编译 amd64 设备程序，再由 Tauri 以 `createUpdaterArtifacts=false` 生成未签名的 `AnyPath_X.Y.Z_x64-setup.exe`，检查 7-Zip 完整性、主程序、`anypath-agent.exe`、`WebView2Loader.dll`，并用 `check-bundle.py` 检查解包路径。更新签名与 `.sha256` 由签名机的 `sign-updates.sh` 生成。

安装包带 [NSIS 钩子](../web/src-tauri/windows/hooks.nsh)（`installerHooks`，x64 与 ARM64 共用）：安装或应用内更新完成后，若没有防火墙规则 `AnyPath-Device-Network` 且此前未询问过，弹出一次 UAC 为设备程序添加入站 UDP 放行规则。真机验收时确认首次安装出现这次 UAC、允许后 `netsh advfirewall firewall show rule name=AnyPath-Device-Network` 能查到规则，再次更新不再询问。

CI 不可用时可在可信 Linux 发行机本地构建并签名。安装 Go（版本见 `go.mod`）、Rust、MinGW-w64、NSIS、7-Zip、minisign、Python 和 Node.js，按需配置 `TAURI_SIGNING_PRIVATE_KEY` 文件路径和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。私钥和口令仅在签名环境中提供。

```bash
rustup target add x86_64-pc-windows-gnu
pnpm run windows:build
```

[本地构建脚本](../scripts/windows-build.sh) 做同样的构建和检查，并在构建时签名、验证更新签名绑定的版本。输出在 `bin/windows/X.Y.Z/`，包含 `AnyPath_X.Y.Z_x64-setup.exe`、同名 `.sig`、`.sha256` 和 `latest.json`。更新签名独立于 Authenticode，当前 EXE 未签署 Authenticode。

### Windows ARM64

Windows runner 使用 Git Bash、Go 和 MSVC ARM64 工具链。Go 设置 `GOOS=windows GOARCH=arm64 CGO_ENABLED=0` 生成设备程序。Tauri 使用 NSIS，设 `createUpdaterArtifacts=false`，CI 不接触签名私钥。除 `7z t` 外，解包复核主程序和设备程序均为 ARM64，执行 `python3 scripts/check-bundle.py 解包目录` 检查路径。同一 EXE 也是应用内更新包，对应清单条目 `windows-aarch64`，更新签名在发行机生成。

### Linux

两个 Ubuntu runner 分别安装 WebKitGTK 4.1、AppIndicator、librsvg、patchelf、libfuse2、file 和 OpenSSL 开发依赖，具体包名以工作流为准。设置 `APPIMAGE_EXTRACT_AND_RUN=1` 和 `NO_STRIP=true`。脚本先用 Go 编译对应架构的设备程序，`tauri.linux.conf.json` 的 `externalBin` 把它放到主程序旁的 `usr/bin/anypath-agent`。Tauri 使用 `--bundles deb,appimage`，主程序名为 `anypath`。

- 测试版 DEB 由 [deb-version.sh](../scripts/deb-version.sh) 把控制文件版本改写为 `X.Y.Z~beta.N`，使 dpkg 认为它低于同号正式版，文件名不变。DEB 用 `dpkg-deb -f` 核对版本和架构（amd64 或 arm64），用 `dpkg-deb -c` 查看内容，解包后检查 `usr/bin/anypath` 和 `usr/bin/anypath-agent`。
- AppImage 检查 ELF 架构，执行 `--appimage-extract`，确认 `squashfs-root/AppRun` 和 `squashfs-root/usr/bin/anypath-agent` 可执行。按架构分别验证内部主程序。AppImage 同时是应用内更新包，客户端原地替换文件后重启。DEB 只提示新版本，由用户从官网下载。
- Linux 客户端静态链接 OpenSSL（`native-tls/vendored`）用于版本推送连接，不依赖系统 libssl 版本。
- 在隔离桌面分别启动两种格式，断网打开本地空间，改变窗口位置和尺寸，退出重启后核对恢复结果。仅完成静态检查的目标单独标注。

### Android ARM64

Ubuntu runner 使用 Temurin JDK 17、Android SDK、NDK 和 Rust Android target。脚本执行 Tauri Android 初始化，复制项目图标，用 NDK 的 `aarch64-linux-android24-clang` 把 `cmd/anypath-android` 编译为 `-buildmode=c-shared` 的 `libanypathnode.so` 放入 `jniLibs/arm64-v8a`，构建 `--apk --target aarch64` 并确认 APK 含该库，用 `zipalign -P 16 -f 4` 对齐并用 `aapt dump badging` 检查包信息。核对 `org.anypath.app`、`versionName`、递增的 `versionCode` 和 `arm64-v8a`。

CI 只输出未签名 APK。签名机安装 Android Build Tools，配置 `ANYPATH_ANDROID_KEYSTORE` 为既有 PKCS12 路径，`ANYPATH_ANDROID_PASSWORD_FILE` 为口令文件路径。可选 `ANYPATH_ANDROID_ALIAS`（默认 anypath）和 `APKSIGNER`（默认 apksigner）。保留 APK 同目录的原始校验清单。

```bash
apk="$raw/AnyPath-Android-arm64/AnyPath-$version-Android-arm64-unsigned.apk"
bash scripts/sign-android.sh "$apk" "$stage"
"${APKSIGNER:-apksigner}" verify --verbose --print-certs "$stage/AnyPath-$version-Android-arm64.apk"
```

核对证书 SHA-256 指纹与上版一致，签名后不得再对齐或修改 APK。只分发签名后的文件，重新计算其摘要。未签名包、凭据、日志及本地配置不得进入分发目录。证书不同时，系统会拒绝应用内更新。

已签名的 APK 也是应用内更新包。客户端经插件 `web/src-tauri/android-installer` 下载，验证更新签名和绑定版本后，再交给系统安装界面。首次安装需要用户允许 AnyPath「安装未知应用」。

### 更新包签名

七个平台共用 Tauri 更新私钥，更新包都在签名机统一签名。先完成 Android 签名，再执行下列命令。脚本在给定目录中逐一查找下列文件，每个只允许一份：两个 Windows EXE、两个 `.app.tar.gz`、两个 AppImage 和已签名 APK。它用 `tauri signer sign --app-version` 生成绑定版本的签名，由 [update-release.mjs](../scripts/update-release.mjs) 逐一验证，最后写入 `bin/updates/X.Y.Z/`，Windows x64 另写 `.sha256`。若 `bin/windows/X.Y.Z/` 已有本地构建并签名的 Windows x64，则直接取用而不重新签名。私钥路径和口令的配置与 Windows x64 相同。

```bash
bash scripts/sign-updates.sh "$raw" "$stage"
```

**测试版的默认目标**。测试版（`X.Y.Z-beta.N`）默认只构建和发布 macOS arm64 与 Windows x64：Client packages 选 `beta`，签名与推送设 `TARGETS="darwin-aarch64 windows-x86_64"`，下载站放 arm64 的 DMG 和 x64 的 EXE。macOS x64、Windows ARM64、Linux 和 Android 在明确要求或整版发布时才构建。

**打包即推送**。2026-12-17 起，只要打了包，就把本次构建的每个平台推送到版本对应的更新通道：`X.Y.Z-beta.N` 进测试渠道，`X.Y.Z` 进正式渠道。产物验证通过后按下文设置 `TARGETS` 签名、推送并运行 `verify-channel.mjs`，安装包放入 `clients/X.Y.Z/`。没有构建的平台保持原样。官网、`clients/` 索引、发行标签和 GitHub Release 仍按整版发布并需要授权。

**单独发布某个平台**。1.0.10-beta.5 起，每个平台有自己的更新清单，可以只发布一部分平台，版本号仍用同一套。给下面三条命令设置 `TARGETS`（清单条目，空格分隔）即可，不设置时为全部七个平台：

```bash
export TARGETS="darwin-x86_64 darwin-aarch64"
bash scripts/sign-updates.sh "$raw"
pnpm run updates:publish
node scripts/verify-channel.mjs "v$version"
```

- `sign-updates.sh` 只签名选定平台，写入各自的 `<条目>.json`。以后用同一版本补签其余平台时写入同一目录，七个平台齐全后生成 `latest.json`。同一平台不可重复签名。
- `publish-updates.sh` 按平台分别检查版本递增，只上传并切换选定平台的清单，其余平台保持原样。发布目录缺少平台清单时由现有 `latest.json` 生成。该渠道从未发布过的平台也会得到一份只有版本号、`platforms` 为空的清单：清单缺失时该平台的客户端会提示“版本查询失败”，有清单则显示没有新版本。七份平台清单版本一致且高于 `latest.json` 时才更新 `latest.json`；它供 1.0.10-beta.4 及更早的客户端和自定义更新来源使用。
- 单独发布不更新官网、`clients/` 索引和 GitHub Release，它们仍按整版发布。需要手动下载时把安装包放入 `clients/X.Y.Z/`，以直链提供，整版发布时沿用同一批文件。
- 服务器监视清单所在目录，按“渠道/条目”推送到 `/ws/releases/<条目>` 与 `/ws/releases/beta/<条目>`；下载站 Nginx 需放行平台清单与这两类地址，见 infrastructure 示例。

目录内含七个更新包、各自的 `.sig`、七份平台清单、Windows x64 的 `.sha256`、`SHA256SUMS.txt` 和完整清单 `latest.json`。清单条目与文件名的对应如下，客户端只接受所选渠道目录中的这些地址。

| 清单条目 | 更新包 |
| --- | --- |
| `windows-x86_64` | `AnyPath_X.Y.Z_x64-setup.exe` |
| `windows-aarch64` | `AnyPath-X.Y.Z-Windows-arm64.exe` |
| `darwin-x86_64`、`darwin-aarch64` | `AnyPath-X.Y.Z-macOS-x64.app.tar.gz`、`AnyPath-X.Y.Z-macOS-arm64.app.tar.gz` |
| `linux-x86_64-appimage`、`linux-aarch64-appimage` | `AnyPath-X.Y.Z-Linux-x64.AppImage`、`AnyPath-X.Y.Z-Linux-arm64.AppImage` |
| `android-aarch64` | `AnyPath-X.Y.Z-Android-arm64.apk`（已签名） |

### 服务器设备程序

单独安装在 Linux 服务器上的 `anypath-agent` 有自己的发布，见 [agent-self-update](../openspec/changes/agent-self-update/design.md)。Client packages 的 `Agent` 任务（`all` 也包含）构建未签名的程序，签名机下载工件后在与构建相同的干净提交上运行 `bash scripts/agent-release.sh all "$raw"`；不带目录时在本机编译，作为备用：

1. **构建**。按 `package.json` 版本用 `CGO_ENABLED=0 -trimpath -ldflags "-s -w -X main.version=X.Y.Z"` 交叉编译 `anypath-agent-X.Y.Z-linux-x64` 和 `-linux-arm64`（CI 或本机），确认 x64 程序 `version` 输出该版本，用与应用内更新相同的密钥 `tauri signer sign --app-version X.Y.Z` 签名，`scripts/agent-release.mjs check` 核对签名与绑定版本，产物与 `SHA256SUMS.txt` 留在 `bin/agent-releases/X.Y.Z/`。同一版本只构建一次。
2. **发布**。程序与清单 `agent-linux-x86_64.json`、`agent-linux-aarch64.json`（`{version, url, signature, size, sha256}`）放入版本对应渠道目录：测试版进 `updates/windows-beta/`，正式版进 `updates/windows/`，且须先有代码相同的测试版。先放程序、再原子替换清单。程序另存一份到下载站 `clients/X.Y.Z/`（附 `anypath-agent-SHA256SUMS.txt`）。设备程序清单不进入 `latest.json` 和七平台合并。
3. **核对**。脚本从公网读回各渠道清单与程序，核对版本、地址、摘要与签名。releases 站点按文件名放行，设备程序的清单、程序与下载站副本的规则见 infrastructure 仓库 `nginx/downloads.conf.example`（2026-12-19 起线上已启用）；新增文件名时先改放行规则。

属于「打包即推送」：核对通过即生效，已开启 `anypath-agent update auto on` 的服务器在下一次检查（启动 1 分钟后、之后每 6 小时）时更新并原地重启。`build` 与 `publish` 可分两步运行；`ANYPATH_UPDATES_ROOT`、`ANYPATH_UPDATES_URL`、`ANYPATH_CLIENTS_ROOT`、`SUDO=` 用于本地演练。

### 原生插件程序

原生插件（[平台指南](platform.md#api-1-原生插件)）与客户端分开发行，版本号独立。程序放在 `https://releases.anypath.org/plugins/<标识>/<版本>/<目标>[.exe]`，签名包经 registry 进入插件市场。以「文件」为例（界面在 `plugins/files`，程序在 `plugins/files-service`），在主仓库根目录执行：

```bash
out=$(mktemp -d)/files
node ../plugins/files/build.mjs programs "$out"
```

1. **签名程序**。五个程序用 `CGO_ENABLED=0` 交叉编译。`macos-arm64`、`macos-x64` 在 macOS 签名机用 Developer ID 签名（`codesign --options runtime --timestamp`）并公证；`windows-x64.exe` 在 Windows 签名机签名。签名会改变字节，之后不得再改动程序。
2. **生成清单**。`node --experimental-strip-types ../plugins/files/build.mjs manifest "$out"` 计算每个程序的字节数与 SHA-256，内联界面，写出 `$out/manifest.json`。
3. **签名清单**。用业务发布者密钥（指纹 `fd499c34…`，与 `internal/plugins.Official` 一致）运行 `node --experimental-strip-types packages/sdk-js/sign.mjs pack <密钥> "$out/manifest.json" "$out/signed.json"`。其他密钥签出的原生包会被客户端和 `anypath-agent` 拒绝。
   「截图」的程序用 Rust 写（`plugins/screenshot-service`）。`screenshot/build.mjs programs` 在 Linux 上用 MinGW 交叉编译 `windows-x64`；macOS 的两个由插件仓库的 Screenshot 工作流构建，手动运行后下载工件 `macos-programs`，与 Windows 程序放在同一目录。该工作流还在 GitHub 的 Windows、macOS 虚拟机上真实截图并核对结果，上架前须通过。发行的程序不带 `drive` 功能（测试接口）。只发部分平台时，用 `TARGETS=windows-x64` 生成清单。证书下来前 macOS 程序用临时签名上架；录屏权限记在 AnyPath 名下，更新插件不影响。
   「菜单栏」（`plugins/menubar-service`）同样用 Rust 写，只有 macOS 程序，由插件仓库的 Menubar 工作流构建并在 macOS 26、27 虚拟机上用真实图标测试，工件也叫 `macos-programs`。
   「启动器」（`plugins/quicklaunch-service`）的构建方式与「截图」相同：Windows 程序在 Linux 上交叉编译，macOS 程序取自 Quicklaunch 工作流的 `macos-programs`。该工作流在 Windows、macOS 26 和 27 虚拟机上用真实按键测试，上架前须通过。「表情包」（`plugins/stickers-service`）同样处理，工作流为 Stickers。
4. **上传程序**（获准发布后）。先传到暂存目录，逐一核对字节数与摘要，再原子更名为 `/var/www/anypath/plugins/<标识>/<版本>/`；已有版本不可覆盖。下载站 Nginx 需放行该目录。用 `curl -fsSL` 下载每个地址并与清单比对。
5. **上架**（获准发布后）。签名包写入 registry 仓库 `history/<标识>-<版本>.json`，运行 registry 与插件仓库的 `check.mjs`，再按官网流程构建 `registry-v1.json`（只列每个插件的最新版本，上限 1 MB）。目录只写简介，安装时才下载 `packages/` 里的签名包，1.0.11-beta.17 之前的客户端读不了。程序上传在前，上架在后，避免客户端看到下载不到的程序。

验收：`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 中的原生插件冒烟；在 Windows、macOS 和 Linux 桌面实际安装，Windows 记录 Defender 与 SmartScreen 表现，macOS 记录 Gatekeeper 表现。交叉编译与模拟设备的结果和真机结果分开记录。

## 4. 汇总完整发行包

继续使用第 2 节的变量。先完成 Android 签名和全部更新包签名。以下命令在主仓库根目录执行，使用 Python 3.11+。将 `RELEASE_DATE` 设为实际发布日期，格式为 `YYYY-MM-DD`。

```bash
cp "$raw"/AnyPath-macOS-*/*.dmg "$stage/"
cp "$raw"/AnyPath-Linux-*/*.deb "$raw"/AnyPath-Linux-*/*.AppImage "$stage/"
cp "$raw"/AnyPath-Windows-arm64/*.exe "$stage/"
python3 scripts/check-client-packages.py "$stage" "$version"
cp "bin/updates/$version/AnyPath_${version}_x64-setup.exe" "$stage/"
node scripts/client-release.mjs stage "$stage" "${RELEASE_DATE:?请设置发布日期}"
(cd "$stage" && sha256sum --check SHA256SUMS.txt)
```

- [八包检查](../scripts/check-client-packages.py) 在复制 Windows x64 之前执行，会写临时摘要。随后 [stage](../scripts/client-release.mjs) 重新计算全部九份摘要。不得颠倒顺序。
- 逐项核对 `$stage`，仅含九份安装包、`release.json`、`SHA256SUMS.txt` 和七份平台架构 JSON，共 18 个文件。扫描解包内容，排除构建机用户路径、个人域名、私钥和私人配置。
- 下文 `X.Y.Z` 同样适用于测试版号。`stage` 同时新建 `docs/releases/vX.Y.Z.json`，已有同名文件时会失败。准备 `docs/releases/vX.Y.Z.md`，把两份文件列入 `scripts/source-files.txt`。运行 `pnpm run review`、`node scripts/release-profile.test.mjs`，检查脱敏源码包。复验历史版本时在临时副本生成并比较，保留原始记录。

### Web 与官网

应用 Web 版使用 `pnpm --dir web run build` 生成 `web/dist`，原生客户端由 Tauri 的 `beforeBuildCommand` 执行同一构建。客户端从本地空间启动，用户自行连接服务器。Web 服务的部署见[平台指南](platform.md)。更新客户端安装包时无需改动用户的自托管实例。

官网由同级 `website`、`registry` 和 `docs` 仓库构建。正式版将主仓库新清单复制为 `../website/clients.json`，更新 `../website/home.html` 的日志。测试版只复制为 `../website/beta.json`，保留正式版清单和日志，测试版高于正式版时官网另列测试版下载区，否则不显示。在 website 目录运行以下命令。输出目录需尚不存在。

```bash
pnpm install --frozen-lockfile --ignore-scripts
node --experimental-strip-types test.mjs
node --experimental-strip-types build.mjs dist
```

检查首页、文档和插件市场。核对九个下载链接、文件大小和校验清单，在窄屏和桌面上检查系统推荐及手动选择，解码二维码确认指向同版本的已签名 APK。

## 5. 正式上线

**以下步骤会影响用户。** 仅在获准发布后操作。准备已通过 CI 的源码、清单与发布说明。保存旧版首页、`clients/current` 指向、Windows 固定下载链接及更新清单，记录上一个可用版本。

1. 按 infrastructure 的 `nginx/downloads.conf.example` 配置下载站。先上传到独立暂存目录，校验无误后在同一文件系统内原子更名为 `/var/www/anypath/clients/X.Y.Z/`。不可覆盖现有版本。修改 Nginx 时先运行 `nginx -t` 再平滑重载。
2. 从 `https://releases.anypath.org/clients/X.Y.Z/` 读取清单、七个索引和九份文件，与本地逐一比对。下列命令可在切换更新源前验证版本目录。脚本会将下载的 x64 文件与 `bin/verified` 中的文件比较，所以先放入本次已验签的副本。

```bash
mkdir -p "bin/verified/$version"
cp "bin/updates/$version/AnyPath_${version}_x64-setup.exe" "bin/verified/$version/"
node scripts/client-release.mjs verify
```

3. 正式版原子切换 `clients/current` 软链接，测试版只切换 `clients/beta`。然后切换官网静态文件。复核 `/clients/latest.json` 及 `/clients/<目标>/latest.json`，目标采用小写，例如 `macos-arm64`；测试渠道对应 `/clients/beta/latest.json` 及 `/clients/beta/<目标>/latest.json`。七份索引用于选择手动下载，其中每个 Linux 索引含两种格式。分别验证 docs 和 plugins 站点及签名目录。
4. 应用内更新。正式渠道目录为 `/updates/windows/`，测试渠道为 `/updates/windows-beta/`，其中每个平台一份 `<条目>.json`，另有合并清单 `latest.json`。目录名沿用旧版客户端的固定地址，七个平台都在其中，DEB 不在应用内安装。下载站 Nginx 需放行这些更新包名，参见 infrastructure 示例。在具备 Nginx 目录写入权限的发行机订阅 `wss://releases.anypath.org/ws/releases`，测试版改为订阅 `/ws/releases/beta`，再执行以下命令。[发布脚本](../scripts/publish-updates.sh) 重新验证 `bin/updates/X.Y.Z/` 的签名，按版本号选择渠道，并用语义化版本检查递增。它逐个上传并比对选定平台的更新包和签名，再切换各平台清单；发布 Windows x64 时切换 `AnyPath-setup.exe`，全部平台版本一致时更新合并清单。正式版缺少代码相同的测试版时退出。`pnpm run windows:publish` 是同一脚本的旧名。演练时设置 `ANYPATH_UPDATES_ROOT`、`ANYPATH_UPDATES_URL=file://…` 和 `SUDO=` 写入临时目录。

```bash
pnpm run updates:publish
node scripts/verify-channel.mjs "v$version"
node scripts/client-release.mjs verify
```

确认原有连接与新连接都收到目标版本，固定地址 `https://anypath.org/download` 仍返回正式版 Windows x64 安装包，发布测试版时它和正式清单都不应变化。`verify-channel.mjs` 校验版本所属渠道中选定平台的清单（默认七个），包括地址、签名和绑定版本。先验证更新渠道再验证全部文件，确保 Windows x64 自动更新包与官网下载包逐字节相同。在干净的 `bin/verified/X.Y.Z/` 核对 14 个附件，排除旧文件。

## 6. 正式标签与回退

确认已审查的提交包含清单与说明，构建输入与第 1 节一致。确认远端没有同名标签后，在有推送授权的情况下执行以下命令。

```bash
git tag "v$version"
git push origin "refs/tags/v$version"
```

测试版标签同样为 `vX.Y.Z-beta.N`。[正式工作流](../.github/workflows/release.yml) 仅在上游仓库标签上运行，测试版创建预发布且不设为最新版。它从更新站重新下载并验证版本、签名与摘要，使用发行说明创建公开的 GitHub Release。核对九份安装包、总清单、总摘要和 Windows 的 `.sig`、`.sha256`、`latest.json`，共 14 个附件。仓库已公开，Release 附件与官网下载为同一批已签名文件，官网仍是主下载渠道，用户无需 GitHub 账号。自行发行参考[平台指南](platform.md)配置独立域名和公钥。

- 校验失败立即停止后续切换。已切换时恢复原首页、平台索引链接和 Windows 固定链接及清单，重新核对 HTTP 与 WebSocket。已安装新版的设备通过更高版本修复。
- 标签工作流遇到网络故障时，先查是否已创建 Release。尚未创建可重跑原标签任务。不要移动标签或覆盖已发布版本。
- 记录每个平台的构建、验签、静态检查、模拟环境与真机测试结果。真机检查首次安装、旧版本升级、本地空间启动、退出重启和数据保留。应用内更新另测延后、确认安装、重启后不重复提醒；Android 测首次授权和取消系统确认后重试；Linux DEB 只应出现新版本提示。未覆盖的设备保持待验收。
