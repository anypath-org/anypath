## 1. 插件中心

- [x] 1.1 先改测试：`web/platform.test.mjs`、`web/compat.test.mjs`、`web/script.test.mjs`、`web/webview.test.mjs`、`web/accounts.test.mjs`、`web/smoke.mjs` 按新布局操作（启用开关、详情中的授权/回滚/卸载、「插件设置」中的来源与检查更新、「发现」中的安装），并断言只有两个视图、同一插件不重复出现
- [x] 1.2 实现：`web/src/platform/market.tsx` 拆出列表行、目录卡片、详情面板和插件设置；`web/src/style.css` 增删样式。验收：1.1 通过，`npm --prefix web run build`
- [x] 1.3 更新 `docs/platform.md`、`docs/setup.md` 中的插件中心说明。验收：`npm run check`

## 2. 验收

- [x] 2.1 `npm run platform:test`、`scripts/smoke.sh`、`npm run review`、`npm run spec:check`，查看电脑和手机宽度的截图（已安装、发现、详情、插件设置）
- [ ] 2.2 真机：Windows、macOS、Android（发版另行安排）

## 3. 去掉回滚，停用移到底部（用户 2026-12-18 决定）

- [x] 3.1 先改测试：`packages/sdk-js/test.mjs`、`web/platform.test.mjs`、`web/compat.test.mjs`、`web/script.test.mjs`、`web/webview.test.mjs`、`web/services.test.mjs`（没有回滚入口，停用与卸载并排，旧列表中的上一版本被丢弃，渲染失败时只提示，原生插件的适用平台）
- [x] 3.2 实现：`sdk.ts`、`modules.ts`、`catalog.ts`、`market.tsx`、`runtime.tsx`、`web/packages.ts`、`main.tsx`。验收：3.1 通过
- [x] 3.3 更新 `docs/platform.md`、`README.zh-CN.md`。验收：`npm run check`

## 4. 安装进度（用户 2026-12-24 反馈：刚点安装就显示已安装，打开却提示正在下载）

- [x] 4.1 设备程序上报已下载字节数：先改 `internal/plugins/host_test.go`，再改 `fetch.go`、`host.go`。验收：`go test ./...`
- [x] 4.2 插件中心和插件页面等程序启动后才算装好：先写 `web/plugin-install.test.mjs`，再改 `native.ts`、`market.tsx`、`runtime.tsx`、`style.css`。验收：`pnpm run platform:test`，查看截图
- [x] 4.3 随客户端测试版发布。结果（2026-12-24）：macOS arm64 与 Windows x64 1.0.11-beta.9（d16da6c，CI 51541819410）已进测试渠道，公网下载核对一致
- [ ] 4.4 真机：安装一个带程序的插件，核对进度、自动打开和「已安装」的时机。——用户本人操作

## 5. 插件大小（用户 2027-01-02 同意）

- [x] 5.1 卡片和详情显示大小，下载进度用同一种单位：`sdk.ts`、`market.tsx`、`runtime.tsx`。验收：`plugin-index.test.mjs`、`plugin-install.test.mjs`、`english.test.mjs`，查看截图
- [x] 5.2 随客户端测试版发布。结果（2027-01-02）：macOS arm64 与 Windows x64 1.0.13-beta.10（77151a9，CI 53234970173）已进测试渠道，公网下载核对一致。未真机验证

## 6. 已安装改为分组卡片，增加短简介（用户 2027-01-02 同意）

- [x] 6.1 清单字段 `summary`：先改 `packages/sdk-js/test.mjs`、`internal/plugins/verify_test.go`，再改 `sdk.ts`、`verify.go`。验收：两份测试通过
- [x] 6.2 分组卡片：先写 `web/plugin-installed.test.mjs`，再改 `market.tsx`、`style.css`、`en.ts`。验收：`pnpm run platform:test`，查看宽窗口、手机、深色和英文截图
- [x] 6.3 更新 `docs/platform.md`。验收：`pnpm run check`
- [x] 6.4 随客户端测试版 1.0.14-beta.1 发布（macOS arm64、Windows x64）。结果（2027-01-02）：50e55c1，CI 53316419874，已进测试渠道，公网下载核对一致。未真机验证
- [x] 6.5 官方插件写中英文短简介，升小版本重新上架（在 6.4 之后）。结果（2027-01-02）：18 个已上架，需要 1.0.14，程序不变；1.0.13 的市场里只剩启动器和按键重映射，发 1.0.14 正式版后恢复
- [ ] 6.7 启动器随它自己的下一版（1.4.0 起）加短简介
- [ ] 6.6 真机：在 Mac 上核对分组和短简介。——用户本人操作

## 记录

- 2026-12-17：1.1–1.3、2.1 完成。测试与实现同步修改，没有先单独跑出失败。`npm run check`、`npm run platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run review`、`npm run spec:check` 通过。看过 1120 与 380 宽的已安装、发现、详情、插件设置截图及深色截图。
- 实现细节：启用开关是带 `aria-pressed` 的按钮，名称沿用「停用 · X」「启用 · X」；「撤销」改为「收回权限」；插件暂停原因和原生插件启动失败的错误直接显示在列表行（替代描述），其余信息在详情；选择插件来源后自动收起「插件设置」；浏览器窄屏时标题栏的页面标题靠左（原先无状态时被推到右侧）。
- 2.2 未做：没有真机验证。
- 2026-12-17：macOS arm64 1.0.10-beta.24（提交 a66b7c7，CI 构建，含本改版与首页去重）已推送测试渠道，`verify-channel.mjs v1.0.10-beta.24` 通过；DMG 在 `clients/1.0.10-beta.24/`，线上校验一致。ad-hoc 签名、未公证，未真机验证。Windows 与 Android 未发布 beta.24。
- 2026-12-17：用户在 Mac beta.24 上发现侧栏插件分组多了边框。原因是插件中心列表的类名 `plugin-list` 与侧栏插件分组同名，列表的边框、圆角和底色套到了侧栏。先加断言（侧栏分组边框、圆角、底色为空）复现失败，列表改名 `installed-rows` 后通过；其余新类名均限定在 `.market` 内，未发现其他冲突。`npm run platform:test`、`scripts/smoke.sh`、`npm run review` 通过。
- 2026-12-18：第 3 组完成。改测试后先确认失败，再实现。随之去掉的还有「回滚过的版本不自动装回」的标记和重复的权限提示；插件类型改变时不再备份旧数据，确认框改为说明会清除。`npm run platform:test`、`npm run check` 通过。
- 2027-01-02：6.1–6.3 完成。`pnpm run check`、`platform:test` 全部测试、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`pnpm run review` 通过；看过 1080 宽浅色、深色、英文和 360 宽截图。卡片上的更新按钮只写「更新」，版本号代替短简介；已停用的插件有新版本时留在「已停用」。
