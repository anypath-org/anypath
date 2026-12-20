## Why

用户要一个文件管理功能：设备把本机文件夹共享为只读或读写，同账号的其他设备查看、下载、上传、删除。按 [0010](../../../docs/decisions/0010-web-view-plugins.md) 的两级插件，这类读写本机目录、后台常驻的功能不应由本体代做；而界面又要在 Android 和浏览器上可用。用户确认采用「服务」模型：原生插件在共享设备上提供文件服务，网页插件做界面，本体只提供通用的运行环境、服务路由和权限（[0011](../../../docs/decisions/0011-plugin-boundary.md)）。

## What Changes

- **原生插件运行环境**：新增 `view: "native"` 插件。签名清单声明各平台程序的下载地址与摘要、发布的服务名和设置界面。桌面客户端启动时运行的插件宿主进程（`anypath-agent`）与无界面服务器上的 `anypath-agent` 负责下载校验、启动看护和私有数据目录。原生插件在任何空间都能运行，与是否登录官方账号无关；首版只接受官方发布者，Android 与浏览器不运行原生插件。
- **设备服务路由**：原生插件把本地服务以服务名发布到组网（只在启用了设备组网的空间，设备已登记时），同账号设备按「设备 + 服务名」经直连、中继或账号服务器转发访问，支持 `GET`、`HEAD`、`PUT`、`POST`、`DELETE`。插件的本机设置通道不经组网，远程无法访问。
- **服务访问权限**：网页插件可声明 `services` 权限，经宿主列出账号内设备、调用指定服务和把文件保存到本机。插件拿不到代理令牌、会话或设备凭据。
- **文件服务插件**（官方原生插件 `org.anypath.business.fileservice`）：在本机设置共享目录，只读或读写；提供列目录、Range 读取、断点上传、新建文件夹、改名、删除。远程删除和覆盖先进共享设备上的回收站，保留 30 天，在本机还原（2026-12-20 去掉回收站，删除和覆盖直接生效，见 files-sync design 第 9 节）。
- **文件管理插件**（官方网页插件 `org.anypath.business.files`）：浏览账号内设备的共享目录，预览、下载；桌面和浏览器还能上传、新建文件夹、改名、删除；Android 只查看和下载。
- **BREAKING** 移除本体内置的只读文件服务、设置页的共享目录、`anypath-agent share` 与「我的设备」中的目录浏览；Android 不再共享本机目录。已有共享在文件服务插件首次运行时以只读方式导入。
- 自动同步不在本变更内，之后作为独立原生插件立项。

## Capabilities

### New Capabilities
- `native-plugins`: 原生插件的包格式、信任范围、安装校验、运行看护、私有数据与本机设置通道。
- `device-services`: 账号内设备按服务名发布和访问服务的路由、选路与方法范围，以及网页插件的服务访问权限。
- `file-service-plugin`: 共享设备上的文件服务：本机设置共享、只读或读写、文件操作与路径安全。
- `file-manager-plugin`: 跨设备文件管理界面在各平台上的功能范围。

### Modified Capabilities
（无。本体内置只读文件服务的需求在未归档的 `device-mesh` 变更中，见 design.md「迁移」。）

## Impact

- 依赖 `remove-local-space`（空间只剩官方账号空间和自建服务器空间）与 `self-hosted-mesh`（任何空间都可启用设备组网，见 [0012](../../../docs/decisions/0012-space-boundary.md)）。

- Go：`internal/mesh`（服务路由、方法放开、移除 `files.go`）、`cmd/agent`（插件子命令、移除 `share`）、`cmd/server/devices.go`（转发接受写方法和请求体）、`cmd/anypath-android`（移除共享）。
- 客户端：`web/src/platform/sdk.ts`（`native` 清单与 `services` 权限）、`web/src/platform/web/bridge.ts`（服务调用、保存文件、原生插件本机通道）、`web/src/platform/devices.tsx` 与设置页、`web/src-tauri/src/node.rs`。
- 插件仓库：新增 `files-service/`（Go 程序与设置界面）和 `files/`（网页插件）；发布产物上传到 `releases.anypath.org/plugins/`。
- 文档：`docs/decisions/0011-plugin-boundary.md`、`docs/platform.md`、`docs/releasing.md`、用户指南。
