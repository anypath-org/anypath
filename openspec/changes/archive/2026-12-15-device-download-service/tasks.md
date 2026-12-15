## 1. 设备程序

- [x] 1.1 `internal/mesh`：`Config.Services`、`Offered`、`Node.Emit`，事件流输出 `info`/`state`，组网对端只允许 GET/HEAD。验收：`go test ./internal/mesh/...` 覆盖外部服务经隧道可达、对端 POST 被拒
- [x] 1.2 `cmd/agent`：`Agent` 可嵌入（构造与处理器从 `main` 抽出），`cloud.json` 读写，`node` 协议 `cloud` 指令与报告，`download enable/disable/status`，`run` 挂载服务，PATH 追加。验收：`go test ./cmd/agent/...` 用模拟 rclone 覆盖开启、列出、下载、停用

## 2. 账号服务器

- [x] 2.1 `cmd/server`：设备服务列表（`/svc/info`、`info` 行）、`downloader` 列与 `POST /api/devices/{id}/downloader`、选择规则、吊销清除。验收：`go test` 覆盖规范“下载设备选择”三个场景
- [x] 2.2 四个接口路由到下载设备，`state` 事件，退回 `hub`，503。验收：`go test` 覆盖“下载请求路由”“旧客户端过渡”场景

## 3. 客户端

- [x] 3.1 `web/src-tauri`：`node_cloud`、启动行 `downloads`、账号空间不再配对、空间传输放行 `devices/{id}/downloader`。验收：Linux、Windows、Android 目标 `cargo check`，`cargo test -p anypath-space`
- [x] 3.2 `web/src`：设置下发、PikPak 设置页、顶栏状态、我的设备下载设备标记与切换、首页与插件页提示。验收：`web/accounts.test.mjs` 覆盖规范“下载设备状态显示”两个场景和切换下载设备；`npm run platform:test`

## 4. 验收与发布

- [x] 4.1 `npm run check`、`npm run platform:test`、`scripts/smoke.sh`（自建空间不受影响）、`docs/platform.md` 与 `docs/setup.md` 更新
- [x] 4.2 本机端到端：模拟网盘 + 账号服务器 + `anypath-agent run`，经 `/api/state`、`/api/download`、`/api/file` 完成一次下载
- [x] 4.3 部署服务器；macOS 版先行发布（1.0.10-beta.5，随 per-platform-updates），其余平台待发
- [ ] 4.4 真机：macOS 客户端作为下载设备完成一次 PikPak 下载；Windows 从 beta.3 升级后已下载文件仍可见。待用户实测

2026-12-15：本变更的功能已随 retire-plugins 从客户端、设备程序和服务端删除，4.4 不再验收。变更不合并规范直接归档，仅作历史记录。
