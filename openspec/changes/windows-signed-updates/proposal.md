# Proposal

## Why
个人电脑需要可直接安装的 Windows 客户端。为了减少每次升级手工复制文件的操作，需要一个固定的 HTTPS 入口，自动验证下载内容并由用户决定何时重启。

## What Changes
- 本地设置提供官方、自托管和禁用更新三种模式，更新来源独立于业务空间。
- 统一 AnyPath 安装身份、签名验证、清单及版本订阅，以 1.0.0 开始正式发行。
- 构建 AnyPath  x64 NSIS 安装包，默认从 releases.anypath.org 获取更新，首次使用不预设空间。
- 使用 Tauri 签名更新，自动检查和下载，在应用左下角提示，用户选择安装后才重启。
- 复用现有 Nginx 提供 HTTPS 应用及更新文件。

## Capabilities
### New Capabilities
- windows-release: 安装、检查、下载与确认更新。

## Impact
影响 Windows 桌面客户端、服务部署和发布脚本。独立代理、同步工具和第三方程序不在桌面自动更新范围，安卓与其他平台保持原有行为。
