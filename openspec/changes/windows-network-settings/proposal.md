# Proposal
## Why
下载耗时较长时，用户无法分辨客户端在查询版本还是等待安装包，也无法为 Windows 客户端单独选择访问 AnyPath 站点的 HTTP 代理。
## What Changes
- 设置页增加默认关闭的本机 HTTP 代理开关和地址。
- 客户端显示检查、下载进度、验签和错误，合并重复检查。
## Capabilities
### New Capabilities
- windows-network — 本机网络设置与更新进度。
### Modified Capabilities
无。
## Impact
Windows 主窗口、原生更新、版本订阅和共享设置页。不修改系统代理或独立设备服务。
