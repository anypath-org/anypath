## 1. 测试准备

- [x] 1.1 新增 `web/test-space.mjs` 模拟已登录自建空间；`platform.test.mjs`、`script.test.mjs`、`webview.test.mjs`、`compat.test.mjs` 改用它，替代 `/?local=1`。验收：这些测试在未改实现前全部通过。另改 `update-source.test.mjs`；`web/smoke.mjs` 改为登录测试空间
- [x] 1.2 先写失败测试：`onboarding.test.mjs`、`accounts.test.mjs` 断言没有「本地空间」「本地工具」，`/?local=1` 按普通地址处理，「切换空间」显示服务器列表并可回到官方账号。验收：测试在实现前失败

## 2. 实现

- [x] 2.1 `transport.ts` 删除 `localStart`；`main.tsx` 删除 `local` 分支、「本地模式」顶栏、登录页「本地空间」按钮；`LocalHome` 改为 `ServerList`（`local.tsx`、`manager.tsx`），官方构建顶部显示官方账号卡片；设置页与快速前往的「返回本地空间」「使用自建服务器」统一为「切换空间」。验收：1.2 的测试通过，`npm --prefix web run build`
- [x] 2.2 旧数据迁入：任何空的空间迁入 `anypath.v1.local` 及插件私有数据后删除旧数据。验收：`accounts.test.mjs` 与 `onboarding.test.mjs` 覆盖规范「迁入本地空间旧数据」两个场景
- [x] 2.3 按键映射启用条件改为当前空间就绪，切换空间时重新应用。验收：`platform.test.mjs` 模拟 Windows 宿主断言 `activate_shortcuts` 随空间切换
- [x] 2.4 离线：断网冷启动打开上次空间，插件与按键映射可用，顶栏提示离线。验收：`accounts.test.mjs` 模拟服务器不可达的冷启动覆盖规范「断网开机」（按键映射部分以模拟宿主命令断言）

## 3. 文档与其他变更

- [x] 3.1 README（中英文）、`docs/platform.md`、`docs/setup.md`、用户指南删除本地空间说明，试用入口改为登录本地测试空间；`web/smoke.mjs` 与 `scripts/smoke.sh` 改用测试账号。验收：`scripts/smoke.sh`、`npm run review`
- [x] 3.2 按 design.md 决策 6 改写其他未归档变更中提到本地空间的需求。验收：`npm run spec:check`

## 4. 验收与发布

- [x] 4.1 `npm run check`、`npm run platform:test`、`node scripts/client-release.test.mjs`、`scripts/smoke.sh`（`ANYPATH_NATIVE_SMOKE=1`）全部通过；对照规范逐条核对。2026-12-15 全部通过；离线以模拟宿主命令验证，未在真机断网测试
- [ ] 4.2 提高版本号并发布 Windows x64 测试版（用户授权后）；真机断网开机验证按键映射。验收：`verify-channel.mjs` 通过，真机结果记录于此
  - 2026-12-16（用户授权只发 macOS）：1.0.10-beta.12（提交 8af1e7d，Actions 运行 49709904293）macOS 双架构已发布到测试渠道，`TARGETS="darwin-x86_64 darwin-aarch64" node scripts/verify-channel.mjs v1.0.10-beta.12` 通过。包体静态检查：标识 `org.anypath.app`、版本、主程序与 `anypath-agent` 架构、归档无 `._` 文件。ad-hoc 签名，未公证；未做 Mac 真机测试。Windows x64 仍为 beta.11，未发布，真机断网验证未做。
  - 2026-12-16：用户在 Mac 上实测 beta.12，「我的设备」报 `Command node_join not allowed by ACL`。原因是设备与原生插件的十个命令自 beta.3 起未列入 Tauri 权限。已修复并加回归测试（提交 b43d064），macOS 双架构 1.0.10-beta.13 已发布到测试渠道，`verify-channel.mjs` 通过，DMG 在 `clients/1.0.10-beta.13/`。修复后的加入流程尚待 Mac 真机确认。
  - 2026-12-16：用户的 Mac（beta.12，正式渠道）每次检查更新都提示「版本查询失败」，而服务端记录 200、同机 curl 2.8 秒返回清单；GitHub mac 构建机和 Linux 无法复现，原因未证实（推测系统证书校验耗时超过 15 秒总时限）。1.0.10-beta.14（提交 a39c318）在失败提示中显示具体原因，并把清单检查时限放宽到 45 秒。按用户要求测试版此后默认只发 macOS arm64 与 Windows x64：beta.14 只发布了 `darwin-aarch64`，`verify-channel.mjs` 通过，DMG 在 `clients/1.0.10-beta.14/`；macOS x64 测试渠道停在 beta.13。待用户在 Mac 上确认结果。
  - 2026-12-16：用户在 Mac 设置页找不到「更新来源」。原因是内置页面在 macOS、Linux 的地址为 `tauri://localhost`，`Url::origin` 返回不透明来源，`read_update_source` 拒绝了本地主窗口。已修复并补测试（提交 b08b960），1.0.10-beta.15 的 `darwin-aarch64` 已发布到测试渠道，`verify-channel.mjs` 通过，DMG 在 `clients/1.0.10-beta.15/`。同一截图中 beta.12 的更新检查显示「已是最新版本」，说明此前的失败为间歇性。待用户确认设置页与设备加入。
