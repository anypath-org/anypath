# Design

## Context

动机见 proposal。长期取舍记入 [0013](../../../docs/decisions/0013-plugin-background.md)，边界原则沿用 [0011](../../../docs/decisions/0011-plugin-boundary.md)，官方与自建空间一致沿用 [0012](../../../docs/decisions/0012-space-boundary.md)。

现状：

- 网页插件跑在 `sandbox="allow-scripts"` 的框架里，只能经 `web/src/platform/web/bridge.ts` 注入的消息端口调用宿主，由 `panel.tsx` 按 `op` 分发。框架只在插件页面显示时挂载（`main.tsx` 以 `key={page}` 渲染）。
- `anypath.storage` 存在本机，按空间槽位保存在 `localStorage`。
- 空间服务端用 SQLite（`cmd/server/accounts.go` 的 `schema`）。`/api/events` 已按账号分开（`s.tenant(account).hub`），事件是字符串，客户端 `realtime.ts` 按名字分发（目前有 `sync`、`devices`）。
- 桌面外壳在 Windows 上用 `RegisterHotKey` 实现按键重映射（`shortcuts.rs`），没有通知能力。关闭主窗口时 `background.rs` 只隐藏窗口，网页继续运行。

## Goals / Non-Goals

**Goals:**

- 三项本体能力不包含任何番茄钟概念：服务端只存不透明的字符串，宿主只转发动作名和通知。
- 计时不依赖任何一端持续写入：同步数据只记录时间点，各端自己推算当前状态。
- 新能力在旧客户端上表现为「需要更新客户端」，不会被误装。

**Non-Goals:**

- 通用的后台任务调度（定时唤醒插件执行代码）。后台实例只在客户端运行期间存在。
- 同步数据的历史版本和撤销。

## Decisions

### 同步数据：服务端一张表，乐观并发

```
plugin_data(account TEXT, plugin TEXT, value TEXT NOT NULL,
            revision INTEGER NOT NULL, updated INTEGER NOT NULL,
            PRIMARY KEY(account, plugin))
```

- `plugin` 由客户端算出：发布者公钥 SHA-256 的前 32 个十六进制字符 + `.` + 插件标识，服务端只校验格式（`^[0-9a-f]{32}\.[a-z0-9][a-z0-9.-]{0,127}$`），不知道它对应什么插件。
- `GET /api/plugin-data/{plugin}` → `{value, revision, time}`，没有数据时 `revision: 0`、`value: ""`。
- `PUT /api/plugin-data/{plugin}`，请求体 `{value, revision}`。在一个事务里比较版本，相同则写入并 `revision+1`，返回 200 和新版本；不同返回 409 和当前内容。以 UTF-16 代码单元计长度，与 SDK 的说法一致；请求体上限 256 KiB。
- `DELETE /api/plugin-data/{plugin}` 无条件删除（只由插件详情的「清除同步数据」调用）。
- 成功写入或删除后 `t.hub.notify("plugin-data:" + plugin)`。事件通道本来就按账号分开，不会推给其他账号。
- 每个账号每分钟最多 120 次写入，超出返回 429，防止出错的插件写爆数据库。
- 账号删除（网页注销和 `anypath-server account remove`）把 `plugin_data` 加入删除清单。
- `/workspace/info` 增加 `"pluginData": true`。客户端按声明启用，不判断空间地址（0012）。

备选：把同步数据做成「文件」那样的设备服务，存在某台常开的设备上。否决：要求有一台设备一直在线，手机和浏览器在那台设备关机时就不能用；空间服务器本来就是常在线的那一方。

备选：CRDT 或按字段合并。否决：通用能力里做合并就要理解数据结构，违背 0011；整份文档加版本号足够让插件自己处理冲突。

### 客户端同步模块

新增 `web/src/platform/sync.ts`：

- 读：经现有的空间请求通道（`request()`，原生客户端为 `workspace_request`）调用接口，成功后把内容和版本写进本机缓存（按空间槽位），离线时从缓存返回并标 `offline: true`。
- 事件：`realtime.ts` 收到 `plugin-data:<plugin>` 时派发窗口事件；同步模块重新读取并通知该插件在本机运行的全部实例。事件通道重连后，对正在运行的插件各读一次。
- 本机写入成功后直接通知本机其他实例，随后到达的服务端事件按版本号去重。
- 服务器时间：每次响应带 `time`，SDK 原样返回，由插件自己计算偏差。宿主不改本机时钟，也不偷偷换算。

### 后台实例：主窗口里的隐藏框架

新增 `web/src/platform/web/background.tsx`，挂在 `App` 层（不随页面切换卸载）。当前空间中满足「桌面客户端、已启用、已授权 `background`」的网页插件各挂一个不可见的框架，复用 `panel.tsx` 的建框、内容安全策略和消息分发，`info` 里 `background: true`。

- 主窗口隐藏到托盘时网页不销毁，框架继续运行。开机自启时窗口一开始就是隐藏的，空间照常加载，后台实例同样启动（需实机核对）。
- 隐藏页面里的定时器会被系统节流，所以准点的事交给原生层（通知预约）；后台实例只处理事件（快捷键、同步变化），对延迟不敏感。
- 加载失败或跳走时停止，1 分钟后重试一次。

备选：后台逻辑放进脚本视图的受限解释器。否决：要求插件写两套代码，且解释器没有网络和计时器，番茄钟也用不上。

备选：要求插件页面一直开着。否决：用户关窗后快捷键就失效，正是要解决的问题。

### 快捷键：外壳注册，网页决定注册哪些

- 外壳引入 `tauri-plugin-global-shortcut`（Windows `RegisterHotKey`、macOS Carbon 热键、Linux X11 `XGrabKey`）。它在 macOS 上不需要辅助功能权限。
- 网页宿主是唯一的决策方：根据当前空间、插件启用和授权状态、本机改键设置算出完整列表，调用 `hotkeys_set(list)`；外壳对比差异进行注册和注销，返回每项的结果（成功、已被占用、平台不支持）。按下时外壳向主窗口发事件 `{plugin, action}`，宿主转给对应的后台实例。
- 和按键重映射共用 Windows 的热键表：任一方占用的按键另一方注册失败，两边都能显示「已被占用」，不需要额外协调。插件之间的冲突由网页宿主在调用前检查。
- 按键写法：`Mod` 在 macOS 为 Command，其他平台为 Ctrl；`Ctrl` 在 macOS 为 Control。界面按平台显示（`⌃⌥P`、`Ctrl+Alt+P`）。
- Wayland 判定：Linux 上存在 `WAYLAND_DISPLAY`，或 `XDG_SESSION_TYPE=wayland`，即视为不支持。在 XWayland 下 `XGrabKey` 只在 X11 窗口有焦点时生效，等于不可用。
- 改键设置存本机 `localStorage`，键为空间槽位、插件和动作。

### 通知：原生层预约

- 外壳提供 `notify_schedule({plugin, id, at, title, body})`、`notify_cancel({plugin, id})`、`notify_clear(plugin)`；`at` 为空表示立即显示。预约按插件分组保存在内存里，每秒对照系统时间检查一次（不用单调时钟：电脑睡眠期间单调时钟可能停走，醒来后会错过）。醒来时已过期不到 1 小时的通知立即显示，更早的丢弃。
- 显示和点击：先做技术验证（任务 3.1）。候选是 `tauri-plugin-notification`，但它在桌面端拿不到点击事件；如果不能满足，就按平台直接调用（Windows Toast 带激活回调，macOS `UNUserNotificationCenter`，Linux D-Bus `notify-rust` 的动作）。点击后外壳显示主窗口，并向网页发 `{plugin}`，由宿主打开插件页面。
- 网页宿主在切换空间、停用、卸载、收回权限时调用 `notify_clear`；外壳退出时内存中的预约自然消失。
- 系统通知的标题固定为插件名称，插件给的标题和正文放进正文，防止插件冒充系统或 AnyPath。标题最多 64 个字符，正文最多 256 个字符。
- 系统未授权通知时返回明确错误，由插件提示用户。

### 设备标识

宿主首次为某空间中的某插件需要 `device` 时，用 `crypto.getRandomValues` 生成 16 字节、以 Base64URL 编码，存在 `localStorage` 中独立于插件数据的键下，卸载插件不清除，退出账号随空间数据一起清除。与账号的设备标识没有关系。

### 清单与权限

`platform/sdk.ts` 的网页视图校验增加：

- 权限 `sync`、`background`、`notifications`、`hotkeys`（各有中文说明，进入安装确认框）。
- `hotkeys` 字段：1–8 项，`id` 符合 `^[a-z][a-z0-9-]{0,31}$` 且不重复，`title` 1–24 个字符，`key` 按上面的写法解析；声明了字段就必须有 `hotkeys` 和 `background` 权限，反之亦然。
- 图标 `timer`。
- 升级时新增动作视为新增权限（沿用新增服务的处理方式）。

旧客户端遇到未知权限会拒绝安装包，因此番茄钟声明 `engines.anypath` 为首个支持的版本，市场显示「需要更新客户端」。`packages/sdk-js` 和插件仓库的 SDK 副本同步更新。

### 番茄钟的状态模型

同步数据是一份 JSON：

```
{ "v": 1,
  "settings": { "focus": 25, "short": 5, "long": 15, "every": 4, "auto": false },
  "timer": { "status": "idle|running|paused", "phase": "focus|short|long",
             "round": 0, "endsAt": 0, "remaining": 0,
             "by": "<device>", "byPlatform": "windows|macos|linux|android|web" },
  "done": { "2026-12-20": 5 } }
```

- 计时中只记 `endsAt`（服务器时间），暂停只记 `remaining`。各端用 `serverTime - 本机时间` 的偏差换算后各自显示倒计时，计时期间不写数据。
- 当前状态是一个纯函数 `derive(state, now)`：阶段到点后，自动开始关闭时进入「等待下一阶段」；开启时按设置逐个推算后面的阶段，长休结束后停在等待专注，免得无人时一直循环、虚增完成数。到点后完成但尚未记入 `done` 的专注数由这个函数算出，下一次写入（任何一端的任何操作）时一并记入。写入带版本号，所以只会记入一次，也不需要有设备准点在线。
- 操作 = 读取最新状态 → `derive` → 应用动作 → 以读到的版本写入；遇到冲突用返回的新状态重来一次。如果动作已经不成立（比如对方已经暂停），就不再写入，按当前状态显示。
- 界面上的主按钮按显示的状态落到具体操作（显示「暂停」就是暂停），对方刚改变状态时不会反转成「继续」；快捷键看不到界面，按读到的最新状态决定「开始/暂停」的含义。
- 提醒：后台实例在 `timer.by` 等于本机 `device`、且状态为计时中时，预约本阶段结束的通知；开启自动开始时还预约之后 24 小时内的阶段结束（最多 16 个）。收到 `onChange` 时先 `notify_clear` 再按新状态重新预约。不是最后操作的设备不预约任何通知。
- 快捷键：后台实例收到动作后执行上面的操作流程，并立即显示一条结果通知。
- `done` 按写入时的设备本地日期记入，只保留最近 365 天。

## Risks / Trade-offs

- [macOS 上隐藏窗口的网页可能被 App Nap 限速，快捷键事件响应变慢] → 原生层负责准点通知；快捷键事件由外壳主动投递。实机测量从按下到通知出现的延迟，超过 1 秒时考虑在外壳中对主窗口关闭 App Nap。
- [Windows 部分键盘布局把 Ctrl+Alt 当作 AltGr，默认按键可能和输入字符冲突] → 默认键选 P、O；用户可以改键；插件详情显示实际注册结果。
- [只在最后操作的设备提醒：如果那台设备关机或 AnyPath 已退出，这次没有任何提醒] → 用户已选择这种方式；界面在计时卡片上显示「将在 <平台> 上提醒」，让用户知道提醒会出现在哪里。在 Android 上操作后不会有提醒，安装说明和界面都写清楚。
- [未签名或未公证的 macOS 构建可能无法显示通知] → 技术验证阶段用测试渠道的签名构建实测；做不到时调用返回错误，插件提示用户。
- [第三方插件滥用后台运行耗电或联网] → 需要用户在安装时同意 `background`；插件详情可以单独收回；后台实例在客户端退出时停止。取舍见 0013。
- [同步数据被出错的插件高频写入] → 服务端按账号限速，64 个插件、每份 64K 代码单元的总量上限。

## Migration Plan

1. 先部署空间服务端（新表和接口向后兼容，旧客户端不受影响），官方空间与自建空间同一版本。
2. 发布支持新能力的客户端测试版（macOS arm64、Windows x64）。
3. 番茄钟声明该客户端版本为最低版本后上架。
4. 回滚：服务端回滚后 `/workspace/info` 不再声明 `pluginData`，客户端读写同步数据报「此空间不支持」，番茄钟显示无法同步；`plugin_data` 表保留，不影响旧版本运行。

## Open Questions

- 通知点击在 Linux 各桌面环境上的支持程度不一，以技术验证结果为准；不支持点击时通知仍然显示。
