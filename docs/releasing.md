# AnyPath 客户端打包与发布规范

只要 Mac 安装包，按第 1 节准备，选第 2 节的 `macOS`，按第 3 节验收两个 DMG 即可。需要 Windows x64 时直接走第 3 节的签名机流程。**只打包到此结束。** 第 4 至 6 节用于完整发行，其中第 5 节会改变公网下载和客户端更新。

## 1. 锁定版本与源码

使用主仓库根目录和 Bash。首次运行安装根目录和 Web 依赖。新版本先提高根 `package.json` 的 `version`，正式版用 `X.Y.Z`，测试版用 `X.Y.Z-beta.N`（N 为 1–98），执行 `npm run version:sync`。这会同步 Web、Tauri、Cargo 和锁文件，并由版本号生成 Android `versionCode` 与 macOS `bundleVersion`。仅复现已有版本时直接检查，避免修改版本。渠道规则见 [0007 正式与测试发行渠道](decisions/0007-release-channels.md)。

| 渠道 | 版本 | Windows x64 清单 | 推送 | 下载站索引 | GitHub Release |
| --- | --- | --- | --- | --- | --- |
| 正式 | `1.0.10` | `/updates/windows/`，同时更新测试渠道 | `/ws/releases` 与 `/ws/releases/beta` | `clients/current`，不低于测试版时也更新 `clients/beta` | 正式版 |
| 测试 | `1.0.10-beta.1` | 仅 `/updates/windows-beta/` | 仅 `/ws/releases/beta` | 仅 `clients/beta` | 预发布，不设为最新 |

正式版不复用测试包。测试通过后，在同一提交只把版本号改为 `X.Y.Z` 重新构建全部平台，再解包比较测试包与正式包，除版本号外应一致。

```bash
set -euo pipefail
npm ci
npm --prefix web ci
node scripts/version.mjs
version=$(node -p 'require("./package.json").version')
git rev-parse HEAD
git status --short
```

同批产物使用相同的客户端源码。记录构建提交和 Actions 运行编号，确认本地没有未提交的构建输入。后续仅补清单和文档等发行材料时，核对与构建提交的差异。任何客户端或打包输入变化都要重新构建受影响的包。

执行 `npm run check`、`npm run platform:test`、`node scripts/client-release.test.mjs` 和 [集成测试](setup.md)。测试使用隔离目录、模拟网盘和测试凭据。主分支 verify 检查与 Client packages 打包是两个工作流。保留构建结果、签名检查和真机验收各自的记录。

## 2. 选择构建目标

[Client packages](../.github/workflows/packages.yml) 使用 Node.js 22、稳定版 Rust、对应 Rust target 和项目锁定的 Web 依赖。工作流设置 `CLIENT`、`TRIPLE` 后调用 [package-client.sh](../scripts/package-client.sh)。每个任务独立生成 `bin/client/`，工件名为 `AnyPath-<目标>`，含 `SHA256SUMS.txt`，保留 7 天。

| 目标 | 环境 | Rust target | 产物 |
| --- | --- | --- | --- |
| macOS-x64 | macos-15 | x86_64-apple-darwin | Intel DMG |
| macOS-arm64 | macos-15 | aarch64-apple-darwin | Apple Silicon DMG |
| Linux-x64 | ubuntu-22.04 | x86_64-unknown-linux-gnu | DEB、AppImage |
| Linux-arm64 | ubuntu-22.04-arm | aarch64-unknown-linux-gnu | DEB、AppImage |
| Windows-arm64 | windows-latest | aarch64-pc-windows-msvc | NSIS EXE |
| Android-arm64 | ubuntu-24.04 | aarch64-linux-android | 已对齐的未签名 APK |
| Windows-x64 | Linux 可信发行机，单独执行 | x86_64-pc-windows-gnu | NSIS EXE、更新签名、摘要、清单 |

**手动构建**。在仓库 Actions → Client packages → Run workflow 选择已审查的分支和目标。也可用已登录的 GitHub CLI。下面三条按需选一条。

```bash
gh workflow run packages.yml --ref main -f target=macOS
gh workflow run packages.yml --ref main -f target=macOS-arm64
gh workflow run packages.yml --ref main -f target=all
```

选 `Linux` 构建两种 Linux 架构，也可选择表中任一 CI 单目标。选 `all` 会运行六个任务，得到八份构建文件。Windows x64 需另行生成。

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
npm --prefix web ci
bash scripts/package-client.sh
```

1. Tauri 运行 Web 构建并将 `web/dist` 内置到 `AnyPath.app`。脚本使用 `--bundles app` 和 `signingIdentity: "-"` 临时签名。
2. 从 Info.plist 的 `CFBundleExecutable` 找到主程序。用 `lipo -verify_arch` 验证 Intel 为 `x86_64`、Apple Silicon 为 `arm64`，用 `codesign --verify --deep --strict` 验证应用签名。
3. 用 `ditto` 复制应用，在暂存目录建立指向 `/Applications` 的链接。用 `hdiutil create` 生成 HFS+、UDZO 压缩的 DMG，再用 `hdiutil verify` 校验。
4. 解包复核应用标识 `org.anypath.app`、版本、架构和拖动安装布局。当前采用 ad-hoc 签名，未使用 Developer ID 或 Apple 公证。下载页须说明这一点。

### Windows x64

在可信 Linux 发行机安装 Go（版本见 `go.mod`）、Rust、MinGW-w64、NSIS、7-Zip、minisign、Python 和 Node.js。使用原有 Tauri 签名密钥，按需配置 `TAURI_SIGNING_PRIVATE_KEY` 文件路径和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。私钥和口令仅在签名环境中提供。

```bash
rustup target add x86_64-pc-windows-gnu
npm run windows:build
```

[构建脚本](../scripts/windows-build.sh) 用 Go 交叉编译 amd64 设备程序，再由 Tauri 生成 NSIS 包。检查 7-Zip 完整性、主程序、`anypath-agent.exe`、`WebView2Loader.dll` 和解包路径，验证更新签名绑定的版本。输出在 `bin/windows/X.Y.Z/`，包含 `AnyPath_X.Y.Z_x64-setup.exe`、同名 `.sig`、`.sha256` 和 `latest.json`。更新签名独立于 Authenticode，当前 EXE 未签署 Authenticode。

### Windows ARM64

Windows runner 使用 Git Bash、Go 和 MSVC ARM64 工具链。Go 设置 `GOOS=windows GOARCH=arm64 CGO_ENABLED=0` 生成设备程序。Tauri 使用 NSIS，设 `createUpdaterArtifacts=false`。除 `7z t` 外，解包复核主程序和设备程序均为 ARM64，执行 `python3 scripts/check-bundle.py 解包目录` 检查路径。手动升级，禁止指向 x64 自动更新清单。

### Linux

两个 Ubuntu runner 分别安装 WebKitGTK 4.1、AppIndicator、librsvg、patchelf、libfuse2、file 和 OpenSSL 开发依赖，具体包名以工作流为准。设置 `APPIMAGE_EXTRACT_AND_RUN=1` 和 `NO_STRIP=true`。Tauri 使用 `--bundles deb,appimage`，主程序名为 `anypath`。

- 测试版 DEB 由 [deb-version.sh](../scripts/deb-version.sh) 把控制文件版本改写为 `X.Y.Z~beta.N`，使 dpkg 认为它低于同号正式版，文件名不变。DEB 用 `dpkg-deb -f` 核对版本和架构（amd64 或 arm64），用 `dpkg-deb -c` 查看内容，解包后检查 `usr/bin/anypath`。
- AppImage 检查 ELF 架构，执行 `--appimage-extract`，确认 `squashfs-root/AppRun` 可执行。按架构分别验证内部主程序。
- 在隔离桌面分别启动两种格式，断网打开本地空间，改变窗口位置和尺寸，退出重启后核对恢复结果。仅完成静态检查的目标单独标注。

### Android ARM64

Ubuntu runner 使用 Temurin JDK 17、Android SDK、NDK 和 Rust Android target。脚本执行 Tauri Android 初始化，复制项目图标，构建 `--apk --target aarch64`，用 `zipalign -P 16 -f 4` 对齐并用 `aapt dump badging` 检查包信息。核对 `org.anypath.app`、`versionName`、递增的 `versionCode` 和 `arm64-v8a`。

CI 只输出未签名 APK。签名机安装 Android Build Tools，配置 `ANYPATH_ANDROID_KEYSTORE` 为既有 PKCS12 路径，`ANYPATH_ANDROID_PASSWORD_FILE` 为口令文件路径。可选 `ANYPATH_ANDROID_ALIAS`（默认 anypath）和 `APKSIGNER`（默认 apksigner）。保留 APK 同目录的原始校验清单。

```bash
apk="$raw/AnyPath-Android-arm64/AnyPath-$version-Android-arm64-unsigned.apk"
bash scripts/sign-android.sh "$apk" "$stage"
"${APKSIGNER:-apksigner}" verify --verbose --print-certs "$stage/AnyPath-$version-Android-arm64.apk"
```

核对证书 SHA-256 指纹与上版一致，签名后不得再对齐或修改 APK。只分发签名后的文件，重新计算其摘要。未签名包、凭据、日志及本地配置不得进入分发目录。

## 4. 汇总完整发行包

继续使用第 2 节的变量。先完成 Android 签名和 Windows x64 打包。以下命令在主仓库根目录执行，使用 Python 3.11+。将 `RELEASE_DATE` 设为实际发布日期，格式为 `YYYY-MM-DD`。

```bash
cp "$raw"/AnyPath-macOS-*/*.dmg "$stage/"
cp "$raw"/AnyPath-Linux-*/*.deb "$raw"/AnyPath-Linux-*/*.AppImage "$stage/"
cp "$raw"/AnyPath-Windows-arm64/*.exe "$stage/"
python3 scripts/check-client-packages.py "$stage" "$version"
cp "bin/windows/$version/AnyPath_${version}_x64-setup.exe" "$stage/"
node scripts/client-release.mjs stage "$stage" "${RELEASE_DATE:?请设置发布日期}"
(cd "$stage" && sha256sum --check SHA256SUMS.txt)
```

- [八包检查](../scripts/check-client-packages.py) 在复制 Windows x64 之前执行，会写临时摘要。随后 [stage](../scripts/client-release.mjs) 重新计算全部九份摘要。不得颠倒顺序。
- 逐项核对 `$stage`，仅含九份安装包、`release.json`、`SHA256SUMS.txt` 和七份平台架构 JSON，共 18 个文件。扫描解包内容，排除构建机用户路径、个人域名、私钥和私人配置。
- 下文 `X.Y.Z` 同样适用于测试版号。`stage` 同时新建 `docs/releases/vX.Y.Z.json`，已有同名文件时会失败。准备 `docs/releases/vX.Y.Z.md`，把两份文件列入 `scripts/source-files.txt`。运行 `npm run review`、`node scripts/release-profile.test.mjs`，检查脱敏源码包。复验历史版本时在临时副本生成并比较，保留原始记录。

### Web 与官网

应用 Web 版使用 `npm --prefix web run build` 生成 `web/dist`，原生客户端由 Tauri 的 `beforeBuildCommand` 执行同一构建。客户端从本地空间启动，用户自行连接服务器。Web 服务的部署见[平台指南](platform.md)。更新客户端安装包时无需改动用户的自托管实例。

官网由同级 `website`、`registry` 和 `docs` 仓库构建。正式版将主仓库新清单复制为 `../website/clients.json`，更新 `../website/home.html` 的日志。测试版只复制为 `../website/beta.json`，保留正式版清单和日志，测试版高于正式版时官网另列测试版下载区，否则不显示。在 website 目录运行以下命令。输出目录需尚不存在。

```bash
npm ci --ignore-scripts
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
cp "bin/windows/$version/AnyPath_${version}_x64-setup.exe" "bin/verified/$version/"
node scripts/client-release.mjs verify
```

3. 正式版原子切换 `clients/current` 软链接，测试版只切换 `clients/beta`。正式版不低于 `clients/beta` 指向的版本时，把 `clients/beta` 也指向正式版。然后切换官网静态文件。复核 `/clients/latest.json` 及 `/clients/<目标>/latest.json`，目标采用小写，例如 `macos-arm64`；测试渠道对应 `/clients/beta/latest.json` 及 `/clients/beta/<目标>/latest.json`。七份索引用于选择手动下载，其中每个 Linux 索引含两种格式。分别验证 docs 和 plugins 站点及签名目录。
4. **仅 Windows x64** 自动更新。正式渠道为 `/updates/windows/latest.json`，测试渠道为 `/updates/windows-beta/latest.json`。在具备 Nginx 目录写入权限的发行机订阅 `wss://releases.anypath.org/ws/releases`，测试版或正式版同时订阅 `/ws/releases/beta`，再执行以下命令。[发布脚本](../scripts/windows-publish.sh) 按版本号选择渠道，用语义化版本检查递增，先校验线上安装包，再切换 `AnyPath-setup.exe` 和清单。正式版高于测试清单时同时进入测试渠道。演练时设置 `ANYPATH_UPDATES_ROOT`、`ANYPATH_UPDATES_URL=file://…` 和 `SUDO=` 写入临时目录。

```bash
npm run windows:publish
node scripts/verify-channel.mjs "v$version"
node scripts/client-release.mjs verify
```

确认原有连接与新连接都收到目标版本，固定地址 `https://anypath.org/download` 仍返回正式版 Windows x64 安装包，发布测试版时它和正式清单都不应变化。`verify-channel.mjs` 校验版本所属渠道，正式版另核对测试渠道提供同一安装包。先验证 Windows 渠道再验证全部文件，确保自动更新包与官网下载包逐字节相同。在干净的 `bin/verified/X.Y.Z/` 核对 14 个附件，排除旧文件。

## 6. 正式标签与回退

确认已审查的提交包含清单与说明，构建输入与第 1 节一致。确认远端没有同名标签后，在有推送授权的情况下执行以下命令。

```bash
git tag "v$version"
git push origin "refs/tags/v$version"
```

测试版标签同样为 `vX.Y.Z-beta.N`。[正式工作流](../.github/workflows/release.yml) 仅在上游仓库标签上运行，测试版创建预发布且不设为最新版。它从更新站重新下载并验证版本、签名与摘要，使用发行说明创建公开的 GitHub Release。核对九份安装包、总清单、总摘要和 Windows 的 `.sig`、`.sha256`、`latest.json`，共 14 个附件。仓库已公开，Release 附件与官网下载为同一批已签名文件，官网仍是主下载渠道，用户无需 GitHub 账号。自行发行参考[平台指南](platform.md)配置独立域名和公钥。

- 校验失败立即停止后续切换。已切换时恢复原首页、平台索引链接和 Windows 固定链接及清单，重新核对 HTTP 与 WebSocket。已安装新版的设备通过更高版本修复。
- 标签工作流遇到网络故障时，先查是否已创建 Release。尚未创建可重跑原标签任务。不要移动标签或覆盖已发布版本。
- 记录每个平台的构建、验签、静态检查、模拟环境与真机测试结果。真机检查首次安装、旧版本升级、本地空间启动、退出重启和数据保留。Windows x64 另测延后、确认安装、重启后不重复提醒。未覆盖的设备保持待验收。
