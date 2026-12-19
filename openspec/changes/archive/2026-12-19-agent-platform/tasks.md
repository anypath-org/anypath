## 1. 服务端

- [x] 1.1 先在 `cmd/server/devices_test.go` 写测试：设备以 `X-AnyPath-Platform: linux` 连接 `/ws/agent` 后列表平台由 `server` 改为 `linux`；未知值和缺少请求头时不变；确认失败
- [x] 1.2 在 `cmd/server/devices.go` 的 `deviceTunnel` 更新平台并通知。验收：1.1 通过，`go test ./...`、`go vet ./...`

## 2. 设备程序

- [x] 2.1 先在 `cmd/agent/device_test.go` 断言平台映射（`linux`、`darwin`→`macos`、`windows`、其他→`server`）与两种登录请求体里的平台，确认失败
- [x] 2.2 `cmd/agent/device.go` 按系统上报；`internal/mesh` 的 `Config.Platform` 非空时连接带 `X-AnyPath-Platform`，agent 传入。验收：2.1 通过，`go test ./...`、`go vet ./...`

## 3. 文档与验收

- [x] 3.1 更新 `docs/platform.md` 设备组网一节。验收：`npm run check`、`npm run spec:check`
- [x] 3.2 本机起空间服务端，用旧凭据（记录为 `server`）以新 agent 连接，看首页显示 Linux 标志与「Linux」
- [x] 3.3 部署官方空间服务端、更新 Rd-Test 上的 `anypath-agent`，首页确认显示 Linux（需用户授权部署）

## 记录

- 2026-12-19：1.1–3.1 完成。`TestDevicePlatformOnConnect`（真实服务端加真实设备节点，`server` 记录随连接改为 `linux`，未知值和不带请求头不变）与 `TestSystemPlatform`、登录请求体断言均先确认失败再实现。`web/accounts.test.mjs` 把模拟的浏览器授权平台改为 `linux`、首页加一台 Linux 设备，断言 Linux 标志与文字（界面代码未改）。`go test ./...`、`go vet ./...`、`npm run check`、`npm run spec:check`、`npm run platform:test`、`npm --prefix web run lint` 通过。
- 3.2 未做真实浏览器对真实服务端的检查：数据通路由 `TestDevicePlatformOnConnect` 覆盖，显示由 `web/accounts.test.mjs` 覆盖，留待 3.3 在官方空间上实看。
- 3.3 2026-12-19（用户「做吧」）：变基到 9553e40 后（合并 `docs/platform.md` 冲突）复跑 `go test ./...`、`go vet ./...`、`npm run check`、`npm run spec:check`、`web/accounts.test.mjs` 通过。官方空间 server 容器由提交 81597fe 的镜像重建（`git archive | docker build`，`/srv/web/anypath-space/` 下 `up -d --no-build --no-deps server`），切换前备份账号库到 `~/.local/share/anypath/backup/space-accounts-20261219-225945.db`（完整性检查通过），旧镜像留作 `anypath-space-server:pre-agent-platform`；`server check` 通过。Rd-Test（本机用户 `anypath-share`）的 `~/.local/bin/anypath-agent` 换成 81597fe 手工构建的 linux-x64（版本号仍记 1.0.10-beta.33，未签名、未进更新渠道；旧程序备份为同目录 `.anypath-agent.bak-20261219-230149`），重启后已连接、已入网，账号库中 Rd-Test 平台由 `server` 变为 `linux`。首页显示待用户在客户端确认；确认后与 3.2 一并勾选并归档。
- 2026-12-19：用户要求归档，3.2 随官方空间的实际结果（账号库中 Rd-Test 为 `linux`）勾选，合并规范到 `openspec/specs/device-mesh/spec.md` 并归档。
