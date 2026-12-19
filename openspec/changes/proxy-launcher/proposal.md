## Why

Codex、Discord 这类应用要经代理才能用，但用户不想开全局代理或 TUN。用户希望在 AnyPath 里点一下就让某个应用走代理启动，并能在桌面放一个走代理的快捷方式（2026-12-19）。

## What Changes

- 新增官方原生插件「代理启动」`org.anypath.business.launcher`，只在 Windows 和 macOS 上运行。
- 添加应用：从本机已安装的应用中选，或手动填路径。另有「终端」类型，打开一个带代理环境变量的终端并可执行一条命令（如 `codex`）。
- 走代理启动：Electron、Chromium 类应用加启动参数 `--proxy-server`，同时设置 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`；两种方式可按应用开关。Squirrel 安装的应用（如 Windows 上的 Discord）经它的 `Update.exe` 传参。
- 应用已在运行且没有走当前代理时，先询问，同意后退出并重新打开。
- 桌面快捷方式：Windows 生成 `.lnk`，macOS 生成一个小 `.app`。快捷方式调用插件程序，启动时读取当前代理地址，AnyPath 不必在运行。
- 代理地址：插件自己的设置里可以填；不填时沿用 AnyPath 交给插件的地址。没有地址时拒绝启动，不退回直连。

## 不在本变更内

- 不认启动参数也不认环境变量的应用（需要 TUN 或系统代理）。
- 需要认证的代理和 SOCKS，与 `plugin-proxy` 一致。
- Discord 语音等 UDP 流量，HTTP 代理管不了。
- Windows 应用商店（MSIX）应用、Linux 桌面。
- 修改系统代理或应用自身的配置文件。

## Capabilities

### New Capabilities

- `proxy-launcher`：应用列表、走代理启动、桌面快捷方式、代理地址。

### Modified Capabilities

（无）

## Impact

- 插件仓库：新增 `launcher/`（界面、构建、测试）、`launcher-service/`（Go 程序，只用标准库）；`native.mjs` 支持只构建部分目标和 Windows 无控制台窗口；README
- 主仓库：`docs/platform.md`；不改客户端和服务端代码，不涉及官方空间差异（0012）
- 上架需用户授权
