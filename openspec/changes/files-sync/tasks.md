## 1. 设备程序：插件程序的出站访问（主仓库）

- [ ] 1.1 先写 `internal/plugins` 测试：运行中的程序凭据经出站入口访问另一台设备上声明过的服务成功，响应和 `X-AnyPath-Route` 原样返回；未声明的服务、缺少或过期的凭据、未启用组网都被拒绝且不向对方发请求；对方离线得到 503；对方 25 秒后才回应的请求不被切断。验收：测试先失败
- [ ] 1.2 实现 `internal/plugins/host.go`（出站入口、`ANYPATH_PEERS`、`ANYPATH_PEERS_TOKEN`、凭据随程序启停）与 `cmd/agent` 的接线，桌面设备程序与 `anypath-agent run` 共用。验收：`go test ./...`、`go vet ./...`，`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`
- [ ] 1.3 `docs/platform.md` 原生插件一节说明出站访问；`docs/decisions/0011-plugin-boundary.md` 服务模型补充程序之间的调用。验收：`npm run check`

## 2. 共享侧：目录树与变化通知（plugins 仓库 `files-service`）

- [ ] 2.1 验证 macOS 监听：用 purego 调 FSEvents（`CGO_ENABLED=0` 交叉编译）；不可行时比较 macOS 构建机 cgo 编译与 kqueue 加轮询，结论写入 design.md 决策 4。验收：在 Mac 上运行验证程序，新建、修改、改名、删除都能收到事件，记录结果
- [ ] 2.2 先写测试：`?tree` 返回全部条目且跳过符号链接、`.anypath-*` 和系统文件；`?watch` 在新建、修改、改名、删除后返回对应路径，无变化 25 秒后正常结束，程序重启后旧游标得到 reset，监听不可用时返回 poll。验收：`go test` 先失败
- [ ] 2.3 实现目录树接口与 `watch` 接口，Linux inotify 与 Windows `ReadDirectoryChangesW` 监听，macOS 按 2.1 的结论实现，任何监听失败时退化为轮询。验收：2.2 通过；`GOOS=windows`、`GOOS=darwin` 的 `go vet` 与构建通过

## 3. 同步方：同步引擎（plugins 仓库 `files-service`）

- [ ] 3.1 先写测试，用两个隔离的 `files-service` 实例（源与同步方，中间是模拟的出站入口）覆盖：
  - 首次同步，含本机已有的相同文件与不同文件；
  - 新增、修改、改名不重新下载；
  - 对方删除的文件进回收站并可还原；本机改过的文件记为冲突，两种处理方式；
  - 本机误删后恢复；本机新增的文件不动；
  - 正在写入的文件等待稳定；
  - 对方离线后恢复、断点续传、空间不足暂停；
  - 无效文件名与大小写冲突跳过；
  - 源重启后全量核对；对方停止共享；删除任务保留文件。

  验收：测试先失败
- [ ] 3.2 实现任务存储、状态机、全量核对与按通知处理、下载与续传、回收站、冲突、本机接口 `/local/sync` 和命令行 `sync add|list|pause|resume|remove`；回收站列表包含同步文件夹。验收：3.1 通过，`files-service` 的 `go test`、`go vet`

## 4. 界面（plugins 仓库 `files`）

- [ ] 4.1 先写 `files/browser.test.mjs` 用例：电脑上浏览另一台设备时有「同步到本机」，浏览器版、Android 和本机没有程序时没有；创建任务的对话框与规则说明；左侧任务状态（正在同步、已同步、等待对方上线、冲突）；冲突处理；删除任务的说明；旧客户端没有出站能力时提示更新。验收：测试先失败
- [ ] 4.2 实现 `files/main.js`、`logic.js`、`local.js`、`index.html`、`style.css`。验收：4.1 通过，`files/test.mjs`、`files/local.test.mjs` 通过

## 5. 验收与发布

- [ ] 5.1 端到端（Linux）：两个 `anypath-agent` 与本地模拟空间，隔离目录，源侧改动 5 秒内出现在同步方；断开源再恢复；源重启。验收：记录结果
- [ ] 5.2 客户端出新测试版（默认 macOS arm64 与 Windows x64），发布后经用户授权上架「文件」新版本
- [ ] 5.3 真机：Mac ↔ Windows 双向各建一个任务（Mac 同步 Windows 的文件夹，Windows 同步 Mac 的文件夹），检查实时性、删除进回收站、冲突、休眠唤醒后继续；Linux 服务器作为源。由用户试用
