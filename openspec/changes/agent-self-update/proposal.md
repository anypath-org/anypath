## Why

服务器上的 `anypath-agent` 是手动放进 `~/.local/bin` 的单个程序，没有单独的发布渠道，也不会更新；每次修复都要人工重新编译替换。用户希望给它加一个自动更新开关。

## What Changes

- `anypath-agent` 带上版本号（构建时写入），新增 `anypath-agent version`。
- 新增 `anypath-agent update [-channel stable|beta]`：立即检查并更新到渠道中的更高版本；新增 `anypath-agent update auto [on|off]`：查看或开关自动更新，默认关闭，保存在设备数据目录 `agent.json`。
- 渠道跟随自身版本：测试版跟测试渠道，正式版跟正式渠道；本地开发构建（版本 `dev`）不自动更新，手动更新须指定 `-channel`。
- 只在 Linux（x64、arm64）上、程序位于当前用户可写且不属于系统目录或 AppImage 的位置时更新自己；随桌面安装包或 DEB 安装的设备程序由各自的安装包更新，命令会说明原因。
- 下载的程序必须带有与桌面应用内更新相同密钥（Tauri 更新密钥）的签名，且签名绑定的版本与清单一致，否则不替换。替换为同目录原子改名。
- 自动更新开启时，`anypath-agent run` 启动 1 分钟后检查一次、之后每 6 小时检查；更新后停止插件和组网，以新程序原地重启（同一进程号，systemd 无感知）。
- 发布：新增 `scripts/agent-release.sh`，在签名机按当前版本交叉编译 Linux x64、arm64 设备程序，用更新密钥签名，写清单 `agent-linux-x86_64.json`、`agent-linux-aarch64.json`，放到与桌面相同的更新目录（测试版进测试渠道；正式版进正式渠道，并在测试渠道较旧时一并更新），程序同时放入下载站 `clients/X.Y.Z/`。不进入桌面的 `latest.json` 和七平台合并逻辑。

不改变的：桌面与 Android 的应用内更新、桌面安装包里设备程序的更新方式、插件自动更新（`plugin auto`）。

## Capabilities

### Modified Capabilities

- `native-plugins`：新增「设备程序自动更新」要求（与「无界面服务器管理插件」同属服务器上的设备程序）。

## Impact

- 设备程序：新增 `cmd/agent/selfupdate.go` 及测试，`cmd/agent/device.go`（子命令、`run` 重启）
- 发布：新增 `scripts/agent-release.sh`、`scripts/agent-release.mjs` 及测试，`package.json` 的 `check`，`docs/releasing.md`
- 文档：`docs/platform.md`、`deploy/anypath-agent.service` 注释
- 与空间无关，不涉及 0012 差异表。签名沿用现有更新密钥，不新增密钥。
