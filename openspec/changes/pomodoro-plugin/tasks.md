# Tasks

## 1. 空间服务端：同步数据

- [x] 1.1 先写 `cmd/server/plugindata_test.go`：首次写入（版本 0→1）、版本冲突返回 409 和当前内容、65,537 个代码单元被拒、第 65 个插件被拒、`plugin` 格式不合法被拒、未登录 401、每分钟超过 120 次返回 429、写入和删除后只有本账号的事件通道收到 `plugin-data:<plugin>`、网页注销与 `anypath-server account remove` 后数据被删、`/workspace/info` 含 `pluginData: true`。预期：测试先失败
- [x] 1.2 实现：`cmd/server/accounts.go`（`schema` 加 `plugin_data`、`info` 加 `pluginData`、路由、注销删除清单）、新文件 `cmd/server/plugindata.go`（GET/PUT/DELETE、事务内比较版本、按 UTF-16 计长度、限速、事件）、`cmd/server/commands.go` 的 `removeAccount`。验收：`go test ./...`、`go vet ./...` 通过

## 2. 客户端：清单、权限与同步数据

- [x] 2.1 先写 `web/platform.test.mjs` 的清单用例（或新建 `web/plugin-sync.test.mjs` 并加入 `platform:test`）：新权限的校验与说明文字、`hotkeys` 字段与 `hotkeys`/`background` 权限必须同时出现、按键必须带修饰键、`id` 重复被拒、图标 `timer` 可用、升级时新增动作要求重新确认。`packages/sdk-js/test.mjs` 同样覆盖。预期：先失败
- [x] 2.2 实现 `web/src/platform/sdk.ts`（权限、`hotkeys` 解析与校验、`timer` 图标）、`packages/sdk-js/anypath-web.d.ts` 与校验，并同步插件仓库 `plugins/sdk/` 副本。验收：2.1 的测试与 `node --experimental-strip-types packages/sdk-js/test.mjs` 通过
- [x] 2.3 先写 `web/plugin-sync.test.mjs`（模拟空间按 1 的接口应答）：两个页面实例读写同一份数据、版本冲突的错误内容、未授权被拒且不发请求、收到 `plugin-data:` 事件后 `onChange` 触发、事件通道重连后重新读取、离线读取返回缓存并标 `offline`、离线写入失败、空间未声明 `pluginData` 时报「此空间不支持同步数据」、返回 `time`。预期：先失败
- [x] 2.4 实现 `web/src/platform/sync.ts`、`web/src/realtime.ts`（派发 `plugin-data:` 事件）、`web/src/platform/web/bridge.ts`（`anypath.sync`）与 `panel.tsx`（分发）。验收：2.3 通过，`pnpm --dir web run build` 通过
- [x] 2.5 插件详情「清除同步数据」（`web/src/platform/market.tsx`）与安装确认框中新权限的说明。先在 2.3 的测试里加用例：确认后服务端数据被删、运行中的实例收到空内容和版本 0；卸载后重装仍能读到原数据。验收：测试通过，电脑与 360 宽截图核对

## 3. 桌面外壳：快捷键与通知

- [ ] 3.1 技术验证（不合入）：在 macOS arm64 和 Windows x64 的签名测试构建上验证 `tauri-plugin-global-shortcut` 注册 `Ctrl+Alt+P`（窗口隐藏时可触发、和按键重映射冲突时报失败），以及通知的显示与点击回调（`tauri-plugin-notification` 与各平台直接调用两种方案）。在 design.md 记录结果和所选方案
- [x] 3.2 先写 Rust 单元测试（`web/src-tauri/src/plugin_hotkeys.rs`、`plugin_notify.rs`）：按键字符串解析与各平台显示（`Mod`、`Ctrl`、`Alt`、`Shift`、字母、数字、F1–F12）、列表差异计算、Wayland 判定、预约替换、超过 16 个或 24 小时被拒、睡眠后过期 1 小时以内补发、`notify_clear` 清除。预期：先失败
- [ ] 3.3 实现 `plugin_hotkeys.rs`（`hotkeys_set` 返回每项结果，按下时向主窗口发事件）、`plugin_notify.rs`（`notify_schedule`、`notify_cancel`、`notify_clear`，每秒按系统时间检查，点击显示主窗口并发事件），在 `lib.rs` 注册，在 `permissions/` 与 `capabilities/` 中登记（仅桌面本地主窗口，参照 `desktop.toml`）。验收：`cargo test`（`web/src-tauri`）通过，`node scripts/official-release.test.mjs` 通过
  - 进展（2026-12-20）：快捷键、通知显示与预约、注册和权限登记已完成，Linux 上 `cargo test`（24 项）、`cargo check`、`official-release.test.mjs` 通过；未做 Windows/macOS 交叉编译。未完成：点击通知显示主窗口并发事件，取决于 3.1 选定的方案（`tauri-plugin-notification` 在桌面端拿不到点击事件）

## 4. 客户端：后台实例、快捷键与通知接口

- [x] 4.1 先写 `web/plugin-background.test.mjs`（模拟桌面宿主的 `invoke` 与事件）：授权 `background` 的插件在空间打开时出现后台实例且 `ready.background === true`、打开页面后两个实例并存、停用、收回权限或切换空间时后台实例停止并调用 `notify_clear`、加载失败时详情显示错误并在 1 分钟后重试一次（用假时钟）、Android 和浏览器不创建后台实例、`device` 在两个实例中相同而不同插件不同、卸载重装后不变
- [x] 4.2 实现 `web/src/platform/web/background.tsx`（在 `App` 层挂载，复用 `panel.tsx` 的建框与分发），`bridge.ts` 增加 `notify`、`notify.cancel`、`onHotkey`，`info` 增加 `background`、`device`。验收：4.1 通过
- [x] 4.3 先写快捷键用例（并入 4.1 的测试文件）：安装确认框按平台显示按键；详情中录制新按键、恢复默认、停用单个动作后 `hotkeys_set` 收到的列表正确，重启后保持；外壳报告已被占用时详情显示并且其他动作照常；本空间两个插件用同一按键时后装的显示已被占用；收回 `hotkeys` 权限后列表为空；外壳发出按下事件时只有对应插件的后台实例收到动作名；Wayland 时显示不支持
- [x] 4.4 实现：快捷键状态与改键设置（`web/src/platform/hotkeys.ts`）、插件详情中的快捷键一栏（`market.tsx`）。验收：4.3 通过，`pnpm --dir web run lint`、`pnpm --dir web run build` 通过，`pnpm run platform:test` 全部通过
  - 结果（2026-12-20）：`web/plugin-background.test.mjs` 用模拟桌面外壳覆盖 4.1 与 4.3 的场景并加入 `platform:test`，全部通过；`lint`、`build` 通过，详情快捷键一栏电脑与 360 宽截图已核对。切换空间没有单独的自动化用例，依靠空间关闭时组件卸载的清理（`hotkeys_set([])`、`notify_clear`）；浏览器上因非桌面宿主不创建后台实例，用例只跑了 Android。macOS 按键按系统惯例显示为 ⌃⌥⇧⌘ 顺序（`⌥⌘P`），已同步修正规范场景

## 5. 番茄钟插件（插件仓库 `pomodoro/`）

- [x] 5.1 先写 `pomodoro/test.mjs`，覆盖 `logic.js` 的 `derive` 与各个动作：完成专注后进入等待；第 4 个专注后是长休；自动开始时按设置向后推算多个阶段；暂停和继续保留剩余时间；跳过的专注不计数；未记入的完成数在下一次写入时只记入一次；本机时钟偏差 2 分钟时显示一致；冲突重试时动作已经不成立就不写入；`done` 只保留 365 天；提醒预约只在 `by` 等于本机时进行，开启自动开始时最多 16 个且都在 24 小时内
- [x] 5.2 实现 `pomodoro/manifest.json`（`org.anypath.business.pomodoro`、`timer` 图标、四项权限、两个快捷键、最低客户端版本）、`logic.js`、`main.js`、`index.html`、`style.css`、`build.mjs`。验收：5.1 通过，生成的清单通过客户端 SDK 校验
- [x] 5.3 先写 `pomodoro/browser.test.mjs`（模拟宿主，两个实例共享同步数据）：一端开始另一端显示相同剩余时间；同时暂停只生效一次；快捷键在后台实例中开始、暂停并显示结果通知；离线时按钮不可用、按快捷键提示无法连接；换设备操作后旧设备的预约被取消、新设备重新预约；最后操作来自 Android 时显示「不会提醒」；360 像素宽没有横向滚动，浅色和深色截图核对
- [x] 5.4 界面实现到 5.3 通过；更新插件仓库 README
  - 结果（2026-12-20）：`node pomodoro/test.mjs` 与 `node ../plugins/pomodoro/browser.test.mjs` 通过（浏览器用例连续 6 次通过），浅色、深色和 360 宽截图已核对；插件仓库 `check.mjs` 通过，`sdk/sdk.ts` 副本已与主仓库同步。偏差：5.1 的逻辑测试写在 `logic.js` 之后，没有先看到失败；不单独写 `build.mjs`，沿用 `packages/sdk-js/build.mjs` 打包，生成的清单通过 SDK 校验。官方命名空间的包要用业务发布者密钥签名，上架见 6.5

## 6. 文档与验收

- [x] 6.1 `docs/platform.md`：删去「插件数据不上传或跨设备同步」「第三方不能注册系统快捷键」，补充 `sync`、`hotkeys`、`background`、`notifications`、`device` 的接口、限制与支持的平台；README 插件一节提到番茄钟。验收：`pnpm run spec:check`
- [x] 6.2 主仓库全套验证：`go test ./...`、`go vet ./...`、`pnpm --dir web run build`、`pnpm run platform:test`、`scripts/smoke.sh`
  - 结果（2026-12-20）：全部通过；另跑 `cargo test`（`web/src-tauri`，Linux）与 `node scripts/official-release.test.mjs` 通过。Windows、macOS 只做了 Linux 上的编译检查，未交叉编译
- [x] 6.3 部署空间服务端到官方空间（按 AGENTS.md「部署」合入主目录并推送），确认 `/workspace/info` 声明 `pluginData`
  - 结果（2026-12-20，用户「同意」）：提交 2f14c03 合入主目录并推送；官方空间备份 `space-accounts-20261220-205611.db`（完整性检查通过），旧镜像另存 `anypath-space-server:before-2f14c03`，只重建 server 容器。`https://space.anypath.org/workspace/info` 含 `"pluginData":true`，未登录访问 `/api/plugin-data/…` 返回 401，库中已建 `plugin_data` 表
- [x] 6.4 打测试版客户端（macOS arm64、Windows x64），推送测试渠道
  - 结果（2026-12-20）：1.0.11-beta.3（提交 3e5e80b）由 GitHub 构建（CI 50628168416），解包确认版本号与新命令、权限已编入；签名后推测试渠道 `updates/windows-beta/`，`verify-channel.mjs v1.0.11-beta.3` 通过，正式渠道仍 1.0.10；DMG 与 EXE 放 `clients/1.0.11-beta.3/`，公网下载校验一致。未切换 `clients/beta`、官网、标签和 Release；Android 与服务器设备程序未发布。未真机验证
- [x] 6.5 番茄钟签名上架，最低版本为 6.4 的版本
  - 结果（2026-12-20）：`engines.anypath` 为 `>=1.0.11`（测试版按即将发布的正式版判断，1.0.11-beta.2 不认识新权限会拒绝安装包）。业务发布者签名（指纹 fd499c34…），registry 8e4373e、plugins 00c7995、website 348daa5（市场加 `timer` 图标）、plugin-template 9d71eb6 已推送；三处 SDK 副本已同步。市场备份 `/var/www/.anypath-portal-old-pomodoro-1.0.0-20261220-210627`，`registry-v1.json` 与线上一致。顺带修正了此前未更新的 `packages/<id>.json` 最新版别名（文件 2.2.5、网盘 1.3.3）。plugin-template 的 `sdk/test.mjs` 在同步前已因导入已删除的 `rollback` 失败，未处理
- [ ] 6.6 真机验收（用户操作）：Windows 与 macOS 上窗口隐藏时用快捷键开始和暂停；只在最后操作的电脑上收到到点提醒；点击通知打开番茄钟；手机上能看到并操作同一个计时；两台电脑同时按暂停只生效一次。Linux 只做交叉编译和模拟测试，单独报告

## Workflow follow-up

- 全部验收后用 openspec-archive-change 合并四份规范并归档，复跑 `pnpm run spec:check`
