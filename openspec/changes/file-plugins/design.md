## Context

划界原则见 [0011 插件与本体的边界](../../../docs/decisions/0011-plugin-boundary.md)，两级插件见 [0010](../../../docs/decisions/0010-web-view-plugins.md)，设备组网见 [0009](../../../docs/decisions/0009-device-mesh.md)。

现状（1.0.10-beta.11）：
- `internal/mesh` 的节点在组网内提供 `/svc/{服务}/`，目前只有内置只读 `files`（`files.go`）和 `info`。共享列表存在节点目录的 `shares.json`，桌面经 `node_shares`、Android 经 `AnyPathNodeShares`、服务器经 `anypath-agent share` 修改。
- 桌面宿主以子进程运行 `anypath-agent node`，经标准输入输出交换 JSON；Android 加载 `libanypathnode.so`，只在前台运行。
- 本机代理 `127.0.0.1:随机端口/d/{设备}/{服务}/…` 带进程令牌，只给宿主，只允许 `GET`、`HEAD`；账号服务器转发 `/api/devices/{id}/svc/…` 也只转发无请求体的请求。
- 网页插件经 MessagePort 调用宿主，只有外观、存储和需确认的剪贴板、选择文件、扫码。插件包验证在 `web/src/platform/sdk.ts`，签名为 ECDSA P-256。

## Goals / Non-Goals

**Goals:**
- 本体新增的部分全部是通用能力：原生插件运行环境、按服务名路由、服务访问权限、保存文件。本体不出现「共享」「回收站」等文件概念。
- 「只能在本机设置共享」由结构保证：设置接口根本不在组网上。
- 文件管理界面一套代码覆盖桌面、Android 和浏览器。

**Non-Goals:**
- 自动同步、远程播放（之后各自立项，作为 `files` 服务的使用者）。
- 第三方或按指纹信任的原生插件发布者、Android 原生插件。
- 按设备授权（读写共享对账号内所有设备开放）、远程还原回收站、文件夹整体上传、视频流式预览。

## Decisions

### 1. 插件宿主进程与账号节点分开
本变更依赖 `remove-local-space`：空间只有官方账号空间和自建服务器空间。

`anypath-agent` 新增插件宿主模式。桌面客户端启动时就以子进程运行它（取代现在登录后才启动的 `anypath-agent node`），宿主通过标准输入告诉它当前空间及该空间已安装的原生插件；切换空间时停止旧空间的插件、启动新空间的插件。当前空间声明启用了设备组网（`/workspace/info` 的 `mesh`，见 `self-hosted-mesh`）且有设备凭据时，同一进程再启动账号节点（组网、隧道、本机代理），并把插件声明的服务挂到节点服务表上。未启用组网的空间里插件照常运行，只是不发布服务。

无界面服务器的 `anypath-agent run` 等于「插件宿主 + 账号节点」，空间固定为它登录的空间。

备选：
- 插件由账号节点运行（上一版设计）。把「运行插件」和「登录账号」绑在一起，自建空间和将来不需要账号的原生插件无法运行，放弃。
- 由 Tauri 宿主运行插件。服务器上没有 Tauri，要写两套，放弃。

### 2. 包格式
清单沿用现有签名信封与 ECDSA 签名，新增：

```json
{
  "apiVersion": 1, "view": "native", "id": "org.anypath.business.fileservice",
  "html": "<设置界面，与网页视图相同的隔离与 CSP>",
  "services": ["files"],
  "programs": {
    "windows-x64": { "url": "https://releases.anypath.org/plugins/<id>/<版本>/windows-x64.exe", "size": 0, "sha256": "…" },
    "macos-arm64": {…}, "macos-x64": {…}, "linux-x64": {…}, "linux-arm64": {…}
  }
}
```

程序太大，不放进清单；签名覆盖摘要即可保证完整性。程序 URL 只允许 `https://releases.anypath.org/plugins/`。Go 端新增同样的签名验证（`internal/plugins`），客户端已验证的包经 `node` 标准输入交给设备程序后仍由 Go 重新验证，不信任页面。

首版信任集合只有官方发布者指纹，与 `sdk.ts` 中 `businessPublisher` 相同。

### 3. 进程模型与本地通道
程序存到 `<应用数据>/plugins/programs/<id>/<版本>/`（各空间共用同一版本的程序文件），数据目录按空间分开：`<应用数据>/plugins/data/<空间来源摘要>/<id>/`，卸载时删除程序、保留数据直到用户选择清除。

启动插件程序时传入环境变量：`ANYPATH_DATA`、`ANYPATH_LISTEN`（`127.0.0.1:0` 由插件监听后在标准输出第一行回报端口）和 `ANYPATH_TOKEN`（随机令牌）。设备程序以该令牌访问插件，插件必须拒绝无令牌请求。插件提供两组路径：
- `/svc/<服务名>/…`：设备服务。设备程序附加 `X-AnyPath-Peer: <请求方设备 ID>`（或 `session` 表示网页会话）。
- `/local/…`：本机接口，供设置界面使用。设备程序只从宿主通道转发到这里，组网和转发进来的请求路径一律映射到 `/svc/`，因此远程到不了 `/local/`。

看护：异常退出后按 1、2、4…最多 60 秒退避重启，10 分钟内连续失败 5 次停止并报告错误。

备选：Unix 套接字或命名管道。Windows 支持不一致，回环端口加令牌足够。

### 4. 服务路由与方法
- 节点服务表由内置 `info` 加各插件声明的服务构成，服务名 `^[a-z][a-z0-9-]{1,31}$`，保留 `info`。
- 本机代理、组网对端处理和账号服务器转发都放开 `PUT`、`POST`、`DELETE` 并转发请求体。新增转发请求头 `Content-Type`、`Content-Length`、`If-Match`、`If-None-Match`；响应头沿用现有白名单。单个请求体上限 64 MiB（大文件由插件分块）。转发的上行字节同样限速并计入月流量。
- 宿主之外的本机程序仍拿不到代理令牌。

### 5. 网页插件的服务权限
清单新增 `services: ["files"]`，与权限 `services` 一起声明；安装与升级比较权限时服务名列表也参与比较，新增服务名需重新同意。桥接新增：
- `anypath.devices()`：同账号设备 `{id, name, platform, online, services}`。
- `anypath.call(device, service, path, {method, headers, body})`：返回 `{status, headers, body: ArrayBuffer}`，响应体上限 32 MiB，用于列目录、预览和分块上传。`body` 可以是 `Blob`，由宿主流式发送。
- `anypath.save(device, service, path, name)`：宿主弹保存对话框并直接写盘，返回进度事件；Android 存入下载目录；浏览器用带会话的转发地址触发浏览器下载。
- 原生插件的设置界面额外有 `anypath.local(path, init)` 和 `anypath.pickDirectory()`（返回本机绝对路径），网页插件没有这两项。

客户端路径：桌面与 Android 经本机代理；浏览器经账号服务器转发（同源会话）。宿主在调用前校验服务名在插件声明中。

### 6. 文件服务插件
放在插件仓库 `files-service/`，独立 `go.mod`，只用标准库，`CGO_ENABLED=0` 交叉编译五个目标。

配置 `data/shares.json`：`[{name, path, mode: "ro"|"rw"}]`。本机接口：`GET/PUT /local/shares`、`GET /local/trash`、`POST /local/trash/restore`。命令行：`share list|add [--rw] <名称> <路径>|remove <名称>|mode <名称> ro|rw`，由 `anypath-agent plugin exec <id> -- …` 以相同环境执行；命令写配置后运行中的服务按修改时间重新读取。

服务接口 `/svc/files/v1/`：
| 请求 | 作用 |
|---|---|
| `GET /v1/` | 共享列表 `{name, mode}` |
| `GET /v1/{共享}/{路径}` | 目录列表或文件（Range） |
| `GET /v1/{共享}/{路径}?upload` | 未完成上传的已写字节数 |
| `PUT /v1/{共享}/{路径}?offset=N&size=M` | 从 `N` 写入分块，写满 `M` 后原子改名；`If-None-Match: *` 表示不覆盖 |
| `POST /v1/{共享}/{路径}?op=mkdir` | 新建文件夹 |
| `POST /v1/{共享}/{路径}?op=move&to=…` | 同一共享内移动或改名，目标存在返回 412 |
| `DELETE /v1/{共享}/{路径}` | 删除（2026-12-20 前为移入回收站） |

- 路径用 `os.Root` 解析，拒绝 `..`、越界和符号链接。
- 文件名规则取三平台交集：拒绝控制字符、`\ / : * ? " < > |`、结尾的点和空格、Windows 保留名（`CON`、`NUL`、`COM1` 等，不区分大小写和扩展名）、超过 255 字节。
- 临时文件 `.<名称>.anypath-part`，与目标同目录，保证同卷原子改名；7 天未续传的临时文件清除。
- 回收站 `<共享根>/.anypath-trash/<时间戳>-<随机>/` 保存原相对路径与删除来源设备，同卷移动不复制数据；每日清除 30 天前的条目。回收站目录和临时文件不出现在列表中，也不能经服务接口直接访问。
- 覆盖上传：先把原文件移入回收站，再把临时文件改名到目标位置。
- 2026-12-20 用户决定去掉回收站：删除直接删除，覆盖直接把临时文件改名到目标位置，`/local/trash` 去掉，早期的 `.anypath-trash` 在启动时删除（files-sync design 第 9 节）。
- 首次在某个空间运行时读取该空间节点目录的旧 `shares.json`（宿主以 `ANYPATH_LEGACY_SHARES` 传入路径），以只读模式导入并重命名旧文件为 `shares.json.imported`。

### 7. 文件管理插件
插件仓库 `files/`，网页视图，`services: ["files"]`。左侧设备与共享，右侧目录列表（名称、大小、修改时间、排序），顶部面包屑。预览：图片和文本按 32 MiB 上限经 `call` 取回显示。上传：选择文件或拖入，8 MiB 分块，失败重试三次后标记失败可续传；队列显示进度。宿主在 `anypath.ready` 的结果中新增 `platform`（`windows`、`macos`、`linux`、`android`、`web`），Android 隐藏写操作。

### 8. 迁移与移除
本体删除 `internal/mesh/files.go`、`node_shares` 与 `AnyPathNodeShares`、设置页共享目录、`anypath-agent share`、「我的设备」目录浏览。「我的设备」保留设备列表、吊销，并显示每台设备提供的服务。`device-mesh` 变更中的「只读文件服务」需求在实施时改写为指向本变更，两者归档顺序为先 `device-mesh` 后本变更。

旧客户端（≤ beta.11）浏览新设备的目录会失败；只影响测试渠道，在发布说明中提示升级。

## Risks / Trade-offs

- [macOS 与 Windows 对下载的可执行文件的拦截] → 设备程序以 HTTP 下载不带隔离属性，子进程可直接执行；仍在 macOS 用 Developer ID 签名程序、Windows 用签名机签名，真机验证 Gatekeeper 与 Defender。
- [原生插件完全受信任，官方签名密钥泄露影响面扩大] → 首版只信任官方发布者，签名密钥仍离线保存，程序 URL 限定域名。
- [读写共享对账号内所有设备开放] → 默认只读、回收站兜底、设备丢失时吊销；按设备授权留待以后。
- [经服务器转发上传会占用转发流量与带宽] → 计入月流量与限速，界面标明转发路径。
- [浏览器会话可写文件，服务器能看到转发内容] → 界面标明；以后可考虑端到端加密。
- [第一个可用版本较晚] → 分阶段交付：运行环境与路由可先用测试插件验证，再做文件服务和界面。

## Migration Plan

1. 本体与设备程序支持原生插件和服务路由，同时保留内置只读服务（过渡）。
2. 发布文件服务插件和文件管理插件到市场。
3. 下一版本体移除内置只读服务与共享设置，文件服务插件导入旧共享。
回滚：保留上一版客户端与插件历史包；插件停用后服务即消失，不影响本体其他功能。
