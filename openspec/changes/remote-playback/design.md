## Context

- 文件服务用 `http.ServeContent` 回应，支持 Range；网盘服务同样按范围读取。经空间服务器转发时，`cmd/server/devices.go` 的 `relay` 传递 `Range`、`If-Range`，回传 `Content-Range`、`Accept-Ranges`。所以只要播放器能拿到一个地址，边下边播和拖动都已具备。
- 桌面和 Android 的页面经本机代理 `http://127.0.0.1:<port>/d/<设备>/<服务>/<路径>` 访问设备，代理只认每次启动随机生成的令牌（请求头 `X-AnyPath-Token` 或查询参数 `t`），令牌只给客户端外壳和宿主页面。浏览器版经 `/api/devices/<设备>/svc/...` 访问，靠同源会话 Cookie。
- 插件页面在 `sandbox="allow-scripts"` 的框架里，来源不透明：既没有令牌，也带不上空间的 Cookie。插件里的 `<video>` 无法直接播放设备上的文件。
- 网页引擎自带的解码能力：macOS（WebKit）能播 MP4/MOV 中的 H.264、HEVC、AAC；Windows（WebView2）能播 H.264、AAC、WebM，HEVC 需系统扩展；Android WebView 视机型而定；都不播 MKV、AVI。

## Goals / Non-Goals

**Goals**：插件一个调用就能播放；不把令牌交给插件或外部程序；电脑和 Android 能交给已装的播放器；不增加安装包体积。

**Non-Goals**：转码、字幕选择、播放列表、记住播放进度、浏览器版的外部播放器。

## Decisions

### 1. 播放器在宿主页面，不在插件框架里

`anypath.play(device, service, path, name)` 经现有 MessagePort 通道到宿主，宿主按与 `call` 相同的规则检查（`permitService`，或原生插件访问本机自己的服务），通过后在宿主页面打开播放器浮层，插件只得到「已打开」或错误。

备选：给插件一个可用于 `<video src>` 的地址。需要放宽框架的内容策略并把有效凭据交给插件，与「插件拿不到令牌」的边界冲突，不采用。

### 2. 单文件播放地址，由外壳签发，本机代理验证

本机代理新增一种凭据：查询参数 `p=<到期时间>.<签名>`，签名为 `HMAC-SHA256(令牌, "GET\n<转义后的路径>\n<到期时间>")` 的十六进制。代理验证：只允许 GET、HEAD；签名覆盖完整路径（设备、服务、文件），改动任何一段即失效；到期时间不超过签发后 12 小时（以代理时钟判断）；令牌随设备程序重启而变，旧地址自然失效。查询中的 `p` 与 `t` 一样在转发前去掉。

签发在外壳（Rust）里完成：外壳已经持有令牌，不需要给 `anypath-agent` 和 Android 库增加新的调用。宿主页面的内置播放器也用这种地址，避免把令牌写进 `<video src>`。

备选：外部播放器直接用 `?t=<令牌>`。任何拿到地址的程序都能读写账号内所有设备，不采用。

### 3. 先探测，再播放

打开播放器时宿主先发一个带 `Range: bytes=0-0` 的 GET（经同一地址），得到状态、类型、大小和连接方式（`X-AnyPath-Route`）。失败时直接显示原因（设备无法访问、本月转发流量已用完、文件不存在）。成功时按类型用 `<video>` 或 `<audio>`，先用 `canPlayType` 判断，播放出错（`MediaError`）时切到「无法在 AnyPath 内播放」并突出外部播放方式。播放器显示连接方式，经服务器转发时提示可能限速。

### 4. 查找外部播放器

外壳只认一张固定的播放器表，不接受页面传来的程序路径：

| 平台 | 播放器 | 查找 | 启动 |
| --- | --- | --- | --- |
| macOS | IINA、VLC、mpv | `/Applications`、`~/Applications` 下的应用包 | `open -a <应用> <地址>` |
| Windows | PotPlayer、VLC、mpv、MPC-HC、MPC-BE | Program Files、用户 AppData\Local\Programs 下的固定路径与 PATH | 直接运行程序，地址作为参数 |
| Linux | mpv、VLC | `PATH` | 直接运行 |

地址作为单独的参数传给程序，不经过命令行解释器。Android 用 `Intent.ACTION_VIEW`（地址 + 由扩展名得出的 MIME 类型）并弹出系统选择框；放在现有的 Android 原生插件里（`android-installer`，只增加一个命令）。「复制播放地址」用已有的剪贴板插件。

### 5. 插件侧

`files/main.js` 判断 `anypath.play` 是否存在：存在时音视频文件点击即播放，菜单增加「播放」；不存在时保持下载。「网盘」共用这段代码，播放路径中带本机钥匙，与浏览、下载相同。不改两者的清单权限，「文件」仍需设备服务权限，「网盘」走本机自己的服务。

## Risks / Trade-offs

- **macOS 上从 `tauri://` 页面播放 `http://127.0.0.1` 的媒体**：`fetch` 已经可以，但媒体由 AVFoundation 加载，App Transport Security 是否放行回环地址需真机确认。不行时改为在外壳注册一个自定义协议，由 Rust 按 Range 转发（本机代理不变）。
- **格式差异**：同一视频在 Mac 能放、在 Windows 不能放是正常现象，靠清楚的提示和外部播放器弥补。
- **流量**：经服务器转发的播放会消耗账号的月转发流量并受限速；中继同样计量。播放器显示连接方式，以后再考虑转码降码率。
- **本机其他程序**：播放地址在有效期内对本机任何程序有效，但只能读那一个文件。
- **播放器查找**：用户装在非默认位置的播放器找不到，此时可复制播放地址。
