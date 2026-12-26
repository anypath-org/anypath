## Why

用户在 Windows 上用终端插件，主要是为了远程连接 Linux 服务器（2026-12-26）。现在只能自己输入 `ssh` 命令，断线后要重输，服务器上没跑完的任务也会丢。

## What Changes

- 终端插件新增「远程连接」：保存服务器列表，并列出 `~/.ssh/config` 里已有的主机，点一下就在新标签连接。
- 连接断开时说明，没在看时发通知，可在原处一键重新连接。
- 每台服务器可选「保持会话」：连接后进入服务器上的 tmux，断线重连后回到原来的画面。

## 不在本变更内

- 上传下载文件、端口转发界面、生成和安装密钥、保存密码、经应用内代理连接。
- 打开另一台 AnyPath 设备的终端，手机和浏览器。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `terminal-plugin`：增加远程连接。该能力由 `terminal-plugin` 变更引入，尚未归档，本变更在它之后归档。

## Impact

- 只改 plugins 仓库的 `terminal/`（界面）和 `terminal-service/`（Go 程序），插件升到 1.1.0。本体、服务端和权限不变，不涉及官方空间差异（0012）。
