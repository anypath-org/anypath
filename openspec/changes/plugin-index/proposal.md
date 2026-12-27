## Why

市场目录 `registry-v1.json` 装着每个插件的完整签名包（含界面代码），11 个插件已到 973 KB，上限 1 MB，每次检查更新都要整份下载。用户认为代码不该放在目录里，并选择在原地址上直接改（2026-12-27）。

## What Changes

- 目录只放简介和安装包的地址、大小、SHA-256；安装或更新时才下载那一个插件的签名包。
- 客户端和命令行程序新旧两种条目都能读，自建市场的旧格式继续可用。
- 官网目录地址不变。所有设备更新到 1.0.11-beta.17 后切换内容；没更新的客户端从那时起读不到市场，已装插件不受影响。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `plugin-platform`：市场目录的条目格式和下载时机。

## Impact

- 主仓库：`web/src/platform/`（`sdk.ts`、`registry.ts`、`catalog.ts`、`market.tsx`）、`cmd/agent/plugin.go`、`docs/platform.md`、`docs/releasing.md`。
- website 仓库：`build.mjs` 生成新目录；registry、plugins 仓库的 SDK 副本同步。
- 线上：`plugins.anypath.org/packages/` 允许跨域读取。空间服务端不变，不涉及官方空间差异（0012）。
- 发布：macOS arm64、Windows x64 和 Android（用户同意一起发）。
