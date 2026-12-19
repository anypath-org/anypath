# 账号设备

## Purpose

账号内的设备（电脑、手机和运行 `anypath-agent` 的服务器）如何登记、显示和彼此连接。

## Requirements

### Requirement: 设备程序上报运行系统
`anypath-agent` 登录时 SHALL 按运行系统上报平台：Linux 为 `linux`，macOS 为 `macos`，Windows 为 `windows`，其他系统为 `server`。`anypath-agent run` 连接账号服务器时 SHALL 以请求头 `X-AnyPath-Platform` 带上同一平台。服务端 SHALL 只接受已知平台（`windows`、`macos`、`linux`、`android`、`server`），与该设备的记录不同时更新记录并通知账号内客户端刷新设备列表；未知值或缺少请求头时 MUST NOT 改动记录。设备凭据 MUST 只能改自己的平台。

#### Scenario: Linux 服务器登录
- **WHEN** 在 Linux 上运行 `anypath-agent login` 并在浏览器允许
- **THEN** 浏览器确认页显示平台「Linux」，首页该设备显示 Linux 标志与「Linux」

#### Scenario: 旧设备重连后更正
- **WHEN** 一台记录为 `server` 的设备换用新版 `anypath-agent run` 在 Linux 上连接账号服务器
- **THEN** 设备记录改为 `linux`，首页随即显示 Linux 标志与「Linux」

#### Scenario: 无效平台
- **WHEN** 设备连接时请求头 `X-AnyPath-Platform` 为未知值
- **THEN** 连接照常建立，平台记录不变
