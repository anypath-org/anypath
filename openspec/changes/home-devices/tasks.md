## 1. 页面

- [x] 1.1 先改测试为失败：`web/smoke.mjs`、`web/platform.test.mjs`、`web/accounts.test.mjs`、`web/onboarding.test.mjs`、`web/update-source.test.mjs` 中的首页标题、设备入口（首页上的设备卡片与菜单内的移除）、Ctrl+K 不再弹出面板、从首页卡片打开不显示侧栏入口的页面
- [x] 1.2 实现：`modules.ts` 去掉设备页，`navigation.tsx` 删除命令面板，`main.tsx` 去掉按钮、快捷键和设置页说明，`overview.tsx` 与 `devices.tsx` 组成新首页，`style.css` 增删样式。验收：1.1 通过，`npm --prefix web run build`
- [x] 1.3 更新 `docs/setup.md`、`docs/platform.md`。验收：`npm run check`

## 2. 验收

- [x] 2.1 `npm run platform:test`、`scripts/smoke.sh`、`npm run review`、`npm run spec:check`，查看电脑和手机宽度的首页截图
- [ ] 2.2 真机：Windows、macOS、Android 上的首页（发版需用户授权）

## 记录

- 2026-12-17：1.1–1.3、2.1 完成。测试是在界面改完后一并更新的，没有先单独跑出失败。`npm run check`、`npm run platform:test`、`npm run review`、`npm run spec:check` 通过；`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 首轮三次里两次在「退出登录」后的 `page.reload()` 中断（测试与页面自身刷新竞争），改为等待页面自身刷新后连续四次通过。已查看 1280 宽、380 宽和深色的首页截图。
- 设备列表接口返回非数组时首页按空列表处理（此前只有设备页受影响，现在首页会请求该接口）。
- 2.2 未做：没有真机验证。
- 2026-12-17：1.0.10-beta.22 测试包（提交 2fd914a）已放到下载站直链，未推送任何更新通道。Windows x64 为本机交叉编译，通过构建脚本的签名、版本、完整性和清单检查，SHA-256 `fefb4d7d…8a5f9cbe`；Android arm64 由 CI 构建、本机签名（v2/v3，证书 `757e8efa…cc5ff8b`），SHA-256 `51e7e80a…fa730947`。线上下载后校验一致。均未做真机测试。
- 2026-12-17：用户要求「打包即推送到对应通道」，已写入 AGENTS.md 与 docs/releasing.md。据此把 beta.22 的 Windows x64 与 Android arm64 推送到测试渠道，`verify-channel.mjs v1.0.10-beta.22` 通过；正式渠道未变。Android 此前在测试渠道停在 beta.3，应用内升级未经真机验证。
- 2026-12-17：按用户反馈去掉设备区末尾的「添加设备」提示卡片，设备图标改为按平台着色的色块（离线为灰色）。`npm --prefix web run lint`、`npm run platform:test`、`scripts/smoke.sh` 通过，看过浅色与深色截图。
- 2026-12-17：按用户要求只发 macOS arm64 的 1.0.10-beta.23（提交 09b7d02，CI 构建）。复核应用标识 `org.anypath.app`、版本与 arm64 架构，CI 摘要一致；`darwin-aarch64` 已推送测试渠道，`verify-channel.mjs v1.0.10-beta.23` 通过；DMG 在 `clients/1.0.10-beta.23/`（SHA-256 `000b5b67…46b77f9b`，线上校验一致）。ad-hoc 签名、未公证，未真机验证。Windows 与 Android 的 beta.23 未发布（用户要求暂停构建），测试渠道仍为 beta.22。
- 2026-12-17：按用户反馈去掉首页「我的设备」标题旁的网络状态徽标（与标题栏重复，标题栏保留），去掉「添加功能」卡片，插件中心入口只留「管理插件」；没有启用功能时显示提示（冒烟脚本覆盖）。需求同步修改。`npm run platform:test`、`scripts/smoke.sh`、`npm run review`、`npm run spec:check` 通过，看过 1280 与 380 宽截图。桌面窗口窄于 550 像素时标题栏本就隐藏状态（既有行为），未改。
- 2026-12-17：按用户要求去掉侧栏内置入口与插件之间的分隔线（`sidebar.tsx`、`style.css`），未归档的 `grouped-plugin-navigation` 需求同步改为不加分隔线。先把断言改为没有分隔线并确认失败，再删除。侧栏插件区滚动断言原在 380 高度下只多出约 2 像素（恰为分隔线），改用 340 高度确保确实溢出。`npm run platform:test`、`scripts/smoke.sh`、`npm run review`、`npm run spec:check` 通过。
  - 补记：上条提交时首轮 `npm run platform:test` 在 `web/accounts.test.mjs:421`（登录后迁移本地插件数量）偶发失败，与此前记录的偶发点相同；单独重跑三次、完整重跑一次均通过。
- 2026-12-17：按用户选择，设备卡片图标改为系统标志（`web/src/platform/logos.tsx`：苹果、Android、Linux 路径取自 Simple Icons 16.41.0，Windows 为四格自绘），服务器保留机柜图形；离线变灰。已告知用户苹果与微软标志的商标使用限制，用户确认采用；NOTICE 记录商标归属与 Android 机器人 CC BY 3.0 署名。`web/accounts.test.mjs` 先断言标志并确认失败，再实现。看过浅色与深色截图。
