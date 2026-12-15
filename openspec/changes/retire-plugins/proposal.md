## Why
现有插件是在不同阶段陆续加入的，功能边界和设备、账号的关系不清。先全部下架并删除功能代码，之后逐个重新设计。按键重映射与设备和账号无关，保留。

## What Changes
- 下架并删除七个插件：PikPak、本地文件、下载任务、数据看板、文件同步、设备概况、导入统计。市场、注册表、插件仓库和客户端内置包中都不再提供。**BREAKING**
- 客户端升级后把这七个插件从已安装列表和隔离区移除；本机上的下载文件、网盘设置、同步目录不清除。
- 保留按键重映射（`org.anypath.business.shortcuts`）。
- 删除这些插件背后的功能代码（1.0.10-beta.6）。**BREAKING**
  - 客户端：文件、任务、看板、同步页面，内置下载设备与配对，Syncthing 托管组件，本机媒体地址，SDK 的 `records`、`files` 组件和 `records`、`device` 视图。
  - 设备程序 `anypath-agent`：rclone 网盘扫描与下载、自建空间的 `AGENT_KEY` 连接、下载服务；只保留账号设备（`login`、`share`、`run`、`logout`、`node`）。`cmd/sync` 删除。
  - 服务端：`/api/state`、`/api/download`、`/api/refresh`、`/api/file`、`/api/records`、写入密钥、配对通道和下载设备选择。账号模式启动时删除 `records`、`write_keys`、`downloaders` 表。自建模式不再使用数据库，只读取管理员配置。
- 保留：账号、空间管理、设备组网与共享目录、插件框架（`page` 的 `text`、`shortcuts` 组件和 `script` 视图）、按键重映射、应用内更新。
- 未归档的 `device-download-service`、`pikpak-device-services`、`portable-sync-engine` 所描述的功能已删除，这三项变更不合并规范直接归档；`realtime-connections` 去掉对「设备代理转发」的修改。其余进行中变更里提到的下载、看板或配对内容属于历史记录，以本变更为准。

## Impact
- `cmd/agent`、`cmd/server`、`cmd/sync`、`internal/mesh`，`web/src`、`web/src-tauri`、`packages/sdk-js`，`compose.yaml`、`.env.example`、CI、相关测试与文档（含用户协议与隐私政策）。
- 同级仓库 `registry`、`plugins`、`website` 与线上插件市场。
- 官方空间部署后，1.0.10-beta.5 及更早的客户端失去 PikPak、下载、看板和配对，账号、设备组网和按键重映射不受影响。已保存的看板记录和写入密钥被删除，部署前备份账号数据库。
- 自建空间升级后同样失去上述接口，旧数据库卷不被改动。
