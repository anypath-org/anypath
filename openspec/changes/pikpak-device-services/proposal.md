## Why
设备管理混入下载规则，停用网盘入口后设备仍持续扫描。

## What Changes
- 设备页只负责连接与能力，官方 PikPak 面板集中网盘、任务与设置。
- 由宿主按授权控制本机网盘服务，保留已排队任务及本地文件访问。

## Capabilities
### New Capabilities

### Modified Capabilities
- pikpak: 配置、扫描和入队按本机插件生命周期执行。

## Impact
Windows 内置 Agent、宿主桥、Web 与说明。独立 Agent 保持原配置。
