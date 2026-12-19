## 1. 服务端

- [x] 1.1 先在 `cmd/server/devices_test.go` 写授权测试（申请→等待 202→查看详情→允许→轮询 201 取凭据并收到提醒邮件→再轮询 410；拒绝 403 且不建设备；过期 410/404；未登录查看与决定 401；已处理 409；无效确认码限流 429；申请限流；确认码大小写与连字符容错；凭据不出现在查看与决定的响应中），确认失败
- [x] 1.2 在 `cmd/server/devices.go` 实现申请状态与四个接口，`cmd/server/accounts.go` 注册路由、`GET /device` 返回网页入口、janitor 清理。验收：1.1 通过，`go test ./...`、`go vet ./...`

## 2. 设备程序

- [x] 2.1 先在 `cmd/agent/device_test.go` 写授权登录测试（打印链接与确认码、等待后保存凭据、拒绝与过期报错、旧服务端提示 `-password`、`-password` 仍走邮箱密码），确认失败
- [x] 2.2 修改 `cmd/agent/device.go` 的 `cmdLogin` 与用法说明。验收：2.1 通过，`go test ./...`、`go vet ./...`

## 3. 网页

- [x] 3.1 先在 `web/accounts.test.mjs` 写 `/device` 页测试（未登录先登录再显示申请；显示名称、平台、IP；允许与拒绝后的结果；无效确认码提示），确认失败
- [x] 3.2 新增 `web/src/platform/authorize.tsx`，接入 `web/src/main.tsx`，补 `web/src/style.css`。验收：3.1 通过，`npm --prefix web run build`、`npm --prefix web run lint`，查看电脑与手机宽度截图

## 4. 文档与验收

- [x] 4.1 更新 `docs/platform.md`（及 `docs/setup.md` 中的登录说明）。验收：`npm run check`
- [x] 4.2 `npm run platform:test`、`npm run spec:check`，本机起空间服务端用真实 `anypath-agent login` 走完浏览器授权
- [x] 4.3 经用户确认后部署服务端，在服务器用户 `anypath-share` 上用浏览器授权登录并启用常驻服务

## 记录

- 2026-12-19：1.1–4.2 完成。服务端测试（405/404）、设备程序测试（`pollFloor` 未定义）、网页测试（找不到「授权设备登录」）均先确认失败再实现。`go test ./...`、`go vet ./...`、`npm --prefix web run lint`、`npm run platform:test`、`npm run check`、`npm run spec:check` 通过。看过 1120 宽浅色与 360 宽深色截图，无横向溢出。本机用真实 `cmd/server`（无发信）、真实 `anypath-agent login` 与 Chromium 走完：打开终端给出的链接、登录、核对名称/平台/IP、允许，终端退出码 0，`device.json` 权限 600，凭据可读设备列表，再次 `login` 提示已登录。邮件提醒仅在单元测试中用模拟邮箱验证。
- 4.3 2026-12-19（用户要求给出登录链接）：官方空间 server 容器由提交 f4b12bf 构建的镜像重建（`git archive | docker build`，`web` 用户的 rootless Docker，`/srv/web/anypath-space/` 下 `up -d --no-build --no-deps server`）。切换前备份账号库到 `~/.local/share/anypath/backup/space-accounts-20261219-184347.db`（完整性检查通过），旧镜像留作 `anypath-space-server:pre-device-auth`。线上 `/workspace/info` 正常，`/device` 返回网页，未登录查看 401、未知轮询 410。服务器用户 `anypath-share` 运行新版 `anypath-agent login`，用户在浏览器确认后登录成功（设备 `rd-test`），`systemctl --user enable --now anypath-agent` 已运行，日志显示已连接并加入组网。
