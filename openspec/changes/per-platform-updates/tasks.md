## 1. 客户端与服务器

- [x] 1.1 `web/src-tauri/update-source`：官方来源按平台的清单与推送地址，自定义来源不变；`updates`、`proxy.rs` 改用。验收：`cargo test -p anypath-update-source`，Linux、Windows、Android 目标 `cargo check`
- [x] 1.2 `cmd/server`：监视平台清单，`/ws/releases/{条目}`、`/ws/releases/beta/{条目}`。验收：`go test ./cmd/server` 覆盖只推送给对应平台、未知条目 404、原地址不变

## 2. 发布工具

- [x] 2.1 `scripts/update-release.mjs`、`sign-updates.sh`、`publish-updates.sh`、`verify-channel.mjs` 支持 `TARGETS`、平台清单、引导与合并清单规则。验收：`node scripts/update-release.test.mjs`，用临时目录演练“先 macOS、后其余平台”
- [x] 2.2 `docs/releasing.md`、`docs/decisions/0007`、infrastructure 的 Nginx 示例

## 3. 上线

- [x] 3.1 `npm run check`、`npm run platform:test`；部署服务器与下载站 Nginx，生成现有平台清单
- [x] 3.2 构建 macOS 1.0.10-beta.5 并只发布 macOS（用户手动下载安装）
- [ ] 3.3 真机：macOS 从 beta.5 起经应用内更新收到下一次单端发布。待后续版本验证
