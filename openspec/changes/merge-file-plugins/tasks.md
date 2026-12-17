## 1. 平台（客户端）

- [x] 1.1 先写测试：`web/platform.test.mjs`（或新建 `web/native-plugins.test.mjs`）覆盖清单校验（原生插件 `services` 权限、`replaces`、`platforms`）、仅界面安装判断、网页↔原生升级保留数据、安装后移除被替换插件、「发现」隐藏被替换插件与已安装行提示、Android 安装提示无本机文件警告、`ready` 的 `local`；确认失败
- [x] 1.2 实现 `web/src/platform/sdk.ts`、`market.tsx`、`catalog.ts`、`native.ts`、`web/panel.tsx`。验收：1.1 通过，`npm --prefix web run build`、lint

## 2. 设备程序与服务器

- [x] 2.1 先写 Go 测试：`internal/plugins/verify_test.go`（`replaces`、`services` 权限）、`host_test.go`（先停后启、接管数据目录、目标目录已存在不覆盖、无本机程序的插件不启动、被替换插件不再启动）、`cmd/agent/plugin_test.go`（安装替换插件不报冲突并移除旧插件）；确认失败
- [x] 2.2 实现 `internal/plugins/verify.go`、`host.go`、`cmd/agent/plugin.go`。验收：`go test ./...`、`go vet ./...`

## 3. 文件插件（plugins 仓库）

- [x] 3.1 合并界面：`files/` 加入「本机共享」（原 `files-service/settings.js` 与样式），清单改为原生 2.0.0；构建脚本生成带程序的清单；`files-service/main.go` 提示文字改用新标识。先改 `files/browser.test.mjs`、`files-service/settings.test.mjs` 断言并确认失败。验收：两侧测试、`go test ./...`、`check.mjs`
- [x] 3.2 更新 plugins 仓库 README；`manifests/` 存放已签名的发布清单，随 4.3 上架时更新

## 4. 文档与验收

- [x] 4.1 `docs/decisions/0011-plugin-boundary.md` 增补，`docs/platform.md` 更新，`openspec/changes/file-plugins` 中 Android 场景注明由本变更细化。验收：`npm run check`、`npm run spec:check`
- [x] 4.2 `npm run platform:test`、`scripts/smoke.sh`、`npm run review`；电脑与手机宽度截图（文件插件的本机共享、插件中心）
- [ ] 4.3 上架文件 2.0.0（签名、上传程序、更新 `manifests/` 与注册表；保留文件管理 1.1.1、文件服务 1.0.2 供旧客户端）——需用户授权
- [ ] 4.4 真机：Windows、macOS 从两个插件升级保留共享；Android 更新后浏览可用

## 记录

- 2026-12-17：1.1 新建 `web/replace.test.mjs`（并入 `platform:test`），先失败后通过；`catalog.ts` 无需改动。2.1 Go 测试先编译失败、`TestPluginReplaces` 失败，实现后 `go test ./...`、`go vet ./...` 通过。3.1 新增 `files/local.js`、`files/local.test.mjs`，`files-service` 的界面文件与 `settings.test.mjs` 已删除；`files-service` 的 `go test`、`files/test.mjs`、`browser.test.mjs`、`local.test.mjs`、`check.mjs` 通过，`build.mjs` 生成 2.0.0 清单（5 个程序）。4.1/4.2：`npm run check`、`spec:check`、`platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run review`、web lint 通过；本机共享与插件中心（电脑、Android 宽度）截图已核对。旧客户端不认识 `replaces` 等字段时跳过新包（「已跳过 1 个无效包」），继续使用原两个插件。未做真机验证。
