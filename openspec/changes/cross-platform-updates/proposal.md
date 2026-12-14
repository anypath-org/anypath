## Why
目前只有 Windows x64 能在应用内更新并选择测试渠道。Windows ARM64、macOS、Linux 与 Android 用户每次都要到官网手动下载，测试版也无法自动送达。

## What Changes
- Windows ARM64、macOS（Intel 与 Apple Silicon）、Linux AppImage 在应用内检查、下载、验签并安装更新，安装后自动重启。
- Android 在应用内下载并验签 APK，经系统安装界面确认后更新。首次需允许 AnyPath 安装未知应用。
- Linux DEB 只提示新版本并引导到官网下载，不在应用内安装。
- 所有平台都可在设置中选择官方、测试版、自托管或禁用更新，规则与 Windows x64 相同。
- 正式与测试渠道的清单沿用 `/updates/windows/` 与 `/updates/windows-beta/`，新增其余平台的条目和安装包。1.0.9 及更早客户端只读取 `windows-x86_64` 条目，不受影响。
- 发布流程增加 macOS 更新包，并在发行机为六个新增更新包生成绑定版本的签名。
- 本机代理设置仍只在 Windows 提供。

## 范围外
- 不做 Apple Developer ID 签名与公证，不建 apt 软件源。
- 不在 Android 后台检查更新，不实现免确认安装。
- 不改变推送协议和版本号规则。

## Capabilities
### New Capabilities
- `client-updates`：各平台应用内更新的检查、下载、校验、安装与手动提示。

## Impact
- 客户端：`web/src-tauri` 更新模块跨平台化，新建 Android 安装插件 `web/src-tauri/android-installer`，权限与能力配置；`web/src` 更新设置与提示。
- 更新源：`web/src-tauri/update-source` 按平台生成安装包地址并校验清单。
- 发行：`.github/workflows/packages.yml`、`scripts/package-client.sh` 生成 macOS 更新包；新增更新包签名与清单脚本，发布与校验脚本覆盖全部平台；下载站 Nginx 允许新文件名。
- 文档：`docs/releasing.md`、`docs/platform.md`，docs 仓库软件更新说明，官网文案。
- 平台：已安装 1.0.9 及更早版本的非 Windows x64 用户需要手动安装一次包含本功能的版本。macOS 临时签名在更新后可能要求重新授予系统权限。
- 与 `beta-update-channel` 中「手动升级平台」要求的关系：本变更上线后该要求只适用于 Linux DEB，归档时一并修订。
