## 1. 客户端

- [x] 1.1 `web/src/platform`：内置包只留按键重映射，`restore` 移除已下架插件，导入时拒绝；更新 `web/*.test.mjs`、`packages/sdk-js/test.mjs`。验收：`npm run platform:test`
- [x] 1.2 `README`、`docs/platform.md`、`docs/setup.md` 去掉已下架插件的使用说明。验收：`npm run check`

## 2. 市场

- [x] 2.1 `registry`、`plugins` 仓库删除七个插件包与清单，`website` 测试与构建通过
- [x] 2.2 部署插件市场，线上目录只含按键重映射。2026-12-15 已上线：`registry-v1.json`、`registry-v2.json` 各 1 项，`registry.json` 为空，已下架包地址返回 404；旧目录备份在 `/var/www/.anypath-portal-old-20261215155015`

## 3. 未完成

- [ ] 3.1 客户端改动随下一个版本发布后，在真机确认升级后插件被移除、按键重映射规则保留。尚未在真机验证

## 4. 删除功能代码

- [x] 4.1 设备程序与服务端：删除 `cmd/agent` 的网盘、下载、旧连接代码和 `cmd/sync`，`cmd/server` 的记录、写入密钥、配对、下载转发；`internal/mesh`、`cmd/server/devices.go` 恢复到下载服务之前。验收：`go test ./...`、`go vet ./...`
- [x] 4.2 客户端：删除 `web/src` 的文件、看板、同步、PikPak 页面与服务层，`web/src-tauri` 的内置设备、同步组件、媒体地址和 `plugin-runtime`；SDK 只留 `page`（`text`、`shortcuts`）与 `script`。验收：`npm run platform:test`、`cargo test`、Windows 与 Android 交叉 `cargo check`
- [x] 4.3 `compose.yaml`、`.env.example`、CI、`scripts/local.sh`、`scripts/source-files.txt`、README、`docs/platform.md`、`docs/setup.md`、`SECURITY.md`、`docs/legal/`。验收：`npm run check`、`scripts/smoke.sh`、`npm run review`
- [x] 4.4 归档已失效的 `device-download-service`、`pikpak-device-services`、`portable-sync-engine`（不合并规范），`realtime-connections` 去掉 `devices` 增量。验收：`npm run spec:check`
- [x] 4.5 发布 macOS 1.0.10-beta.6 测试版更新
- [x] 4.6 备份账号数据库后部署官方空间，确认已删除接口返回 404、三张表已删除、设备与登录正常
- [ ] 4.7 真机：macOS 从 beta.5 升级到 beta.6 后登录、我的设备、共享目录访问正常。待用户实测
