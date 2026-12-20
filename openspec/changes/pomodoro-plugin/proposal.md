## Why

用户想要一个番茄时钟插件：在任意设备上开始的计时，其他设备都能看到并接着操作；电脑上不打开窗口也能用全局快捷键开始、暂停和跳过（2026-12-20）。现有平台做不到：插件数据只存在本机（`docs/platform.md`「插件数据不上传或跨设备同步」），第三方插件不能注册系统快捷键，网页插件也只在页面打开时运行。

按 [0011](../../../docs/decisions/0011-plugin-boundary.md)，这三项是多个插件都会用到的基础能力，由本体以权限形式提供，番茄钟是第一个使用者。用户决定（2026-12-20）：

1. 全局快捷键和后台运行对第三方插件开放，靠用户确认和宿主限制保证安全，记入 [0013](../../../docs/decisions/0013-plugin-background.md)。
2. 快捷键、后台运行和到点提醒先只做桌面端（Windows、macOS、Linux）。
3. 到点提醒只在最后操作计时的那台设备上出现。

## What Changes

- **账号同步数据**：新增权限 `sync`。空间服务端为每个账号的每个插件保存一份文档（最多 65,536 个代码单元），写入带版本号，冲突时拒绝；变化通过现有事件通道通知该账号的各端。SDK 新增 `anypath.sync`。空间在 `/workspace/info` 声明 `pluginData` 后客户端才启用，官方空间与自建空间相同。
- **全局快捷键**：清单新增 `hotkeys`（动作、名称、默认按键）和同名权限。用户在安装确认和插件详情里看到并可修改按键，宿主向系统注册；插件只收到被触发的动作名，读不到按键。
- **后台运行**：新增权限 `background`。桌面客户端在空间打开且插件启用时，为插件保留一个隐藏实例，窗口隐藏到托盘时继续运行，接收快捷键和同步变化。
- **定时通知**：新增权限 `notifications`。插件可立即显示或预约系统通知，计时由客户端原生层负责，可取消；点击通知打开该插件。
- **设备标识**：`anypath.ready` 返回 `device`，每台设备、每个空间、每个插件各不相同的随机标识，用于判断「最后操作的设备」，不能跨插件关联。
- **番茄钟插件** `org.anypath.business.pomodoro`（插件仓库）：专注、短休、长休循环，时长和长休间隔可设；全端同步当前计时、设置和每日完成数；默认快捷键开始/暂停、跳过；到点由最后操作的设备提醒。
- 侧栏图标新增 `timer`。
- `docs/platform.md` 删去「第三方不能注册系统快捷键」「插件数据不上传或跨设备同步」，补充新接口。

## 不在本变更内

- Android 和浏览器的全局快捷键、后台运行和通知。这两端照常运行网页插件，可以查看和操作同步的计时，但收不到快捷键和提醒。Android 常驻通知里的操作按钮另行立项。
- 离线写入。断网时同步数据只读（返回上次读到的内容），写入失败；不做离线队列和合并。
- 番茄钟的任务清单、标签和统计导出。
- Wayland 下的全局快捷键（系统不提供注册接口），界面提示不可用。
- 插件之间共享同步数据。

## Capabilities

### New Capabilities

- `plugin-sync-data`：插件按账号保存、读取和同步一份数据，版本冲突、变化通知、清除与随账号删除。
- `plugin-hotkeys`：插件声明全局快捷键，用户确认与改键，注册、冲突与支持的平台。
- `plugin-background`：桌面端的后台实例、定时通知和插件设备标识。
- `pomodoro-plugin`：番茄钟的计时循环、全端同步、快捷键操作、提醒与统计。

### Modified Capabilities

（无。网页插件的基本规范仍在未归档的 `web-view-plugins` 变更中，新能力独立成规范。）

## Impact

- 服务端 `cmd/server`：`plugin_data` 表、`/api/plugin-data/{key}` 的 GET/PUT/DELETE、事件 `plugin-data`、账号删除时一并删除、`/workspace/info` 声明 `pluginData`
- 客户端 `web/src`：`platform/sdk.ts`（权限、`hotkeys` 校验、`timer` 图标）、`platform/web/bridge.ts` 与 `panel.tsx`（新接口）、后台实例宿主、插件详情的按键与「清除同步数据」、`packages/sdk-js` 的类型与校验，以及插件仓库中的 SDK 副本
- 桌面外壳 `web/src-tauri`：引入 `tauri-plugin-global-shortcut`、`tauri-plugin-notification`；快捷键注册与冲突、通知预约与取消、点击通知打开插件；Tauri 权限登记
- 插件仓库：新增 `pomodoro/`
- 文档：`docs/platform.md`、`docs/decisions/0013-plugin-background.md`
- 平台：快捷键、后台和通知覆盖 Windows x64、macOS、Linux（X11）；同步数据覆盖全部客户端与浏览器。需要新版客户端与空间服务端，插件声明最低客户端版本
- 上架和发版需用户授权（插件上架按「改插件即上架」惯例执行）
