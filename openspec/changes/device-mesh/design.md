## Context
账号模式下每个账号一个 `hub`（`cmd/server/pair.go`），只允许一台设备经 `/ws/agent` 在线，客户端请求经该连接反向代理到设备的 `/api/state`、`/api/file` 等接口。设备只能作为桌面客户端的附属进程配对，没有独立登录方式。Go 设备程序 `anypath-agent` 目前只随 Windows 客户端打包，macOS、Linux 和 Android 没有。

用户已确定：
- 采用内嵌组网为主、账号服务器转发兜底；
- 内地中继使用备案的阿里云主机；
- 首批只做官方账号空间；
- Android 与桌面同批完成；
- 无界面设备在服务器上用账号登录。

长期决策见 [0009 账号内设备组网](../../../docs/decisions/0009-device-mesh.md)。

## Goals / Non-Goals
- 目标：同账号设备无需手工配置即可互访；视频级带宽尽量直连；Web 版仍可用；凭据和目录访问受控。
- 非目标：可写远程文件、转码、社区插件网络能力、Android 后台常驻。自建空间组网原为非目标，现由 `self-hosted-mesh` 实现，中继改为空间配置（0012）。

## Decisions

### 控制面
Headscale 与账号服务器同机部署，控制协议经 `https://mesh.anypath.org` 对外，管理 API 只监听本机，由账号服务器用 API 密钥调用。账号 `id` 对应 Headscale 用户 `a<id>`。访问策略按用户隔离，设备服务收到连接后再用 `WhoIs` 核对对端属于同一账号。

入网时设备以设备凭据调用 `POST /api/mesh/join`，服务器生成一次性、10 分钟有效、非临时的预授权密钥，返回密钥、控制地址和设备主机名（设备 ID）。节点状态保存在设备的应用数据目录。吊销设备、退出或注销账号时，服务器删除对应节点。

### 中继
DERP 地图只列自建区域：海外（与账号服务器同机）和内地（阿里云按流量计费，峰值 100 Mbps，备案域名，443 端口）。海外中继用 Headscale 内置的 DERP 与 STUN（`verify_clients` 开启），内地中继用独立 `derper` 并以 `--verify-client-url` 指向 Headscale，只允许已入网节点使用。中继流量按节点计量，超过阈值时告警。

### 多设备与设备凭据
新增 `devices` 表：`id`、`account`、`name`、`platform`、`capabilities`、`node`、`credential` 摘要、`created`、`seen`。账号下多台设备各自经 `/ws/agent`（以设备凭据区分）在线，连接按设备保存。原有附属进程配对（Windows 本地同步与下载用的单设备 `hub`）保持不变、不写入设备表，两者在 Windows 上并存；合并留待以后。

原生客户端登录后由宿主（Rust）以会话调用 `POST /api/devices` 取得凭据并直接写入设备目录，凭据不经过页面；空间传输中这条请求不对页面开放。再次登录时若账号仍列出已存设备则复用，否则重新登记。退出登录时宿主先以会话吊销本机（`POST /api/devices/{id}/revoke`，原生空间传输只发 GET/POST），再删除凭据。

`POST /api/device/login` 接受邮箱、密码和设备名称，沿用登录限流，成功后返回设备凭据（随机 32 字节，仅存摘要，吊销前长期有效），并给账号邮箱发新设备提醒。设备凭据只能调用设备接口（`/ws/agent`、`/api/mesh/join`、设备心跳），不能读取记录或修改账号。改密码和注销使全部设备凭据失效。

### 设备程序
`internal/mesh` 封装 `tsnet.Server`：`Dir` 在应用数据目录，`Hostname` 为设备 ID，`ControlURL` 来自入网响应，首次入网后不再使用预授权密钥。

设备服务在组网内监听固定端口，入口为 `/svc/<服务名>/`，请求须来自同账号节点（WhoIs 核对）。最初内置的只读文件服务（`internal/mesh/files.go`、`anypath-agent share`、「我的设备」共享目录）已由 `file-plugins` 变更移除，文件共享改由原生插件「文件服务」提供，本体只保留 `/svc/info` 与插件服务的路由，见 [0011](../../../docs/decisions/0011-plugin-boundary.md)。

### 本机代理与选路
设备程序监听 `127.0.0.1` 随机端口，每次启动生成随机令牌，只交给宿主。地址形如 `http://127.0.0.1:<端口>/d/<设备>/<服务>/<路径>?t=<令牌>`。代理先经 `tsnet` 拨号目标设备（直连或中继由 Tailscale 选择），3 秒内未建立则改走账号服务器转发。选路结果按设备缓存，并定期重试组网。

### 账号服务器转发
新路由 `/api/devices/{id}/svc/{服务}/...` 经目标设备的 WebSocket 转发，只允许会话或同账号设备凭据访问。按账号限速，并设月流量上限，初始值在技术验证后确定，作为配置项。Web 版只能走这条路径。

### 平台承载
- 服务器：`anypath-agent` 增加 `login`、`share`、`run` 子命令，提供 systemd 单元示例。
- 桌面（Windows、macOS、Linux）：宿主启动 `anypath-agent node`，以 stdin/stdout 的 JSON 行交换启动参数、共享目录和状态。Windows 同时保留原有配对附属进程。
- macOS、Linux 桌面：Tauri `externalBin` 按平台打包同一 Go 程序，`package-client.sh` 交叉编译，macOS 随应用签名。
- Android：Go（`cmd/anypath-android`）以 `-buildmode=c-shared` 为 `arm64` 编译成 `libanypathnode.so` 放入 `jniLibs`，Rust 宿主运行时 `dlopen` 调用导出的 JSON 接口，无需 Kotlin 插件。应用不能枚举网络链路，Go 内用 bionic `getifaddrs` 经 `netmon.RegisterInterfaceGetter` 注入接口列表。节点只在应用前台运行：页面隐藏时停止，重新可见时复用已存凭据启动。

### 插件接口（后续变更）
业务插件目前只能是声明式页面，脚本插件运行在隔离 Worker 中，均不接触网络。设备列表与设备服务地址暂只供宿主自身的「我的设备」页使用（原生端为本机代理地址，Web 版为账号服务器转发地址）。插件 `devices` 权限随远程播放插件另立变更设计，届时只对官方签名插件开放。

## Risks / Trade-offs
- Android 嵌入 `tsnet` 的网络接口枚举和省电策略风险最大，在技术验证阶段先验证。
- 打洞失败的流量全部经中继，内地中继成本取决于直连率，需实测后定限额。
- 设备凭据泄露等于该设备身份泄露。凭据只能访问设备接口，可单独吊销，新设备有邮件提醒。
- 账号被盗后可访问所有设备的共享目录。共享默认为空，只读，并发送新设备提醒。
- Headscale 是社区项目，协议跟随 Tailscale 客户端。锁定 `tailscale.com` 与 Headscale 版本，升级前在测试环境验证。

## 技术验证结论

### 0.1 控制面与隔离（2026-12-15，本机）
版本：Headscale v0.29.8（校验发布摘要），`tailscale.com` v1.106.5，`derper` 同版本，Go 1.27.5。测试程序和配置在仓库外的临时目录，未进入代码库。
- 访问策略 `{"src":["autogroup:member"],"dst":["autogroup:self:*"]}` 被 v0.29.8 接受，可实现按账号（Headscale 用户）隔离，无需为每个账号生成规则。
- 同账号两节点经 `tsnet` 入网后，Range 请求返回 206，路径为直连。
- 其他账号的节点在网络列表中看不到目标设备；直接按地址请求，40 秒内无响应，数据包被丢弃。
- 预授权密钥第二次使用被拒绝（`authkey already used`）。
- `derper --verify-client-url http://<headscale>/verify` 可用，中继只接纳 Headscale 已登记节点。强制中继（`TS_DEBUG_ALWAYS_USE_DERP=1`）时传输正常。
- 删除 Headscale 节点后，该设备无法再入网，原有访问立即失效。
- 本机回环吞吐：直连 72 Mbps，经本机中继 256 Mbps（8 核，用户态网络栈，只能说明数量级，不代表公网性能）。
- 实现注意：`tsnet.Server` 每次启动都必须设置 `ControlURL`，否则回落到 Tailscale 官方控制面。设备程序要固定写入控制地址，并在测试中断言这一点。
- 测试节点可用 `CGO_ENABLED=0` 交叉编译到 Windows、macOS、Linux 的 x64 与 ARM64 以及 Android ARM64，单个约 21–23 MB（已去符号）。打包体积需在 3.5、3.6 评估。

## Migration Plan
1. 技术验证不改正式代码，结论记入本文件。
2. 先上线多设备与设备登录，现有单设备配对继续可用。
3. 部署 Headscale 与中继，客户端随新版本获得组网，旧客户端继续走账号服务器转发。
4. 回退时停用组网入网接口，客户端自动退回转发路径。
