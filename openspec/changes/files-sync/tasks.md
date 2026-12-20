## 1. 设备程序：插件程序的出站访问（主仓库）

- [x] 1.1 先写 `internal/plugins` 测试：运行中的程序凭据经出站入口访问另一台设备上声明过的服务成功，响应和 `X-AnyPath-Route` 原样返回；未声明的服务、缺少或过期的凭据、未启用组网都被拒绝且不向对方发请求；对方离线得到 503；对方 25 秒后才回应的请求不被切断。验收：测试先失败
- [x] 1.2 实现 `internal/plugins/host.go`（出站入口、`ANYPATH_PEERS`、`ANYPATH_PEERS_TOKEN`、凭据随程序启停）与 `cmd/agent` 的接线，桌面设备程序与 `anypath-agent run` 共用。验收：`go test ./...`、`go vet ./...`，`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`
- [x] 1.3 `docs/platform.md` 原生插件一节说明出站访问；`docs/decisions/0011-plugin-boundary.md` 服务模型补充程序之间的调用。验收：`npm run check`

## 2. 共享侧：目录树与变化通知（plugins 仓库 `files-service`）

- [x] 2.1 决定 macOS 监听：kqueue 监听文件夹加定期复查，不用 FSEvents（purego 无法在本机验证、cgo 改变构建流程），结论写入 design.md 决策 4。验收：plugins 仓库 `.github/workflows/native.yml` 在 GitHub macOS 与 Windows 虚拟机上运行 `files-service` 测试，新建、追加修改、改名、删除、新子文件夹都收到通知（2026-12-18 两次运行通过）
- [x] 2.2 先写测试（`watch_test.go`）：`?tree` 返回全部条目且跳过符号链接、`.anypath-*` 和系统文件，读不了的文件夹带 error，文件返回自身；`?watch` 在新建、修改、改名、删除后返回对应路径，只订阅子文件夹时路径相对它，无变化时按时结束，旧实例或无效游标得到 reset，事件丢失时 reset，监听不可用或中途失败时返回 poll；macOS 的快照比对在 Linux 上单测。验收：故意改坏实现后测试失败
- [x] 2.3 实现 `tree.go`、`watch.go`、`watch_linux.go`（inotify）、`watch_windows.go`（`ReadDirectoryChangesW`，忽略文件夹自身的修改事件）、`watch_darwin.go` 与 `scan.go`（kqueue 加复查）、`watch_other.go`（轮询）。验收：`go test -race`、`go vet` 通过；`GOOS=windows`、`GOOS=darwin`、`GOOS=freebsd` 的 `go vet` 与构建通过；三系统工作流通过

## 3. 同步方：同步引擎（plugins 仓库 `files-service`）

- [x] 3.1 先写测试（`sync_test.go`），用两个隔离的 `files-service` 实例（源与同步方，中间是模拟的出站入口）覆盖：
  - 首次同步，含本机已有的相同文件与不同文件；
  - 新增、修改、改名不重新下载；
  - 对方删除的文件进回收站并可还原；本机改过的文件记为冲突，两种处理方式；
  - 本机误删后恢复；本机新增的文件不动；
  - 正在写入的文件等待稳定；
  - 对方离线后恢复、断点续传、空间不足暂停；
  - 无效文件名与大小写冲突跳过；
  - 源重启后全量核对；对方停止共享；删除任务保留文件。
  - 大文件下载期间新的小改动照常同步；同一文件的新版本替换正在下载的旧版本。

  验收：测试先失败（编译失败；之后逐项故意改坏改名识别、冲突判断、稳定判断、续传、整夹进回收站、文件名检查，相应测试失败）
- [x] 3.2 实现任务存储（`sync_tasks.go`）、出站访问（`sync_peer.go`）、引擎（`sync.go`：状态机、全量核对与按通知处理、常驻下载队列与续传、回收站、冲突）、本机接口 `/local/sync`（`sync_local.go`）和命令行 `sync add|list|pause|resume|remove`；回收站列表包含同步文件夹；空闲空间（`disk_*.go`）。验收：3.1 通过，`go test -race -count=3`、`go vet` 通过；三系统工作流通过（`TestSyncNames` 需要源能保存 `a:b.txt` 和只差大小写的文件名，只在 Linux 上运行）

## 4. 界面（plugins 仓库 `files`）

- [x] 4.1 先写测试：`files/sync.test.mjs`（电脑上的界面放进宿主同款隔离框架，背后是两个真实的文件程序和模拟的出站入口）覆盖浏览另一台设备时有「同步到本机」、浏览本机共享时没有；创建任务的对话框与规则说明；未选文件夹与文件夹重叠的提示；左侧任务状态（已同步、冲突、等待对方上线、已暂停）；冲突处理与回收站；暂停、继续；删除任务的说明；旧客户端没有出站能力时提示更新。`files/browser.test.mjs` 增加浏览器版与 Android 没有「同步到本机」。验收：测试先失败（找不到「同步到本机」）
- [x] 4.2 实现 `files/sync.js`（只属于「文件」，「网盘」组装时去掉）、`index.html`、`style.css`，`main.js` 只加一个界面更新钩子。验收：`files/sync.test.mjs`、`files/browser.test.mjs`、`files/local.test.mjs`、`files/test.mjs`、`drives/browser.test.mjs` 通过；截图人工查看

## 5. 验收与发布

- [x] 5.1 端到端（Linux）：`scripts/files-smoke.mjs`（`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`）增加第三台设备，真实的本地服务器、三个 `anypath-agent`、隔离目录；同步机的程序经自己设备程序的出站入口、设备代理和服务器转发访问源。结果（2026-12-18）：首次同步通过；源侧新文件 1.0 秒后出现在同步机；对方删除的文件进同步机回收站；源的设备程序停止期间的改动在源重启后 2.8 秒补上；大文件经限速的服务器转发下载期间小改动不受影响。直连路径不在此测试内（与原有说明一致，由 `internal/mesh` 测试覆盖）
- [x] 5.2 客户端出新测试版（默认 macOS arm64 与 Windows x64），发布后经用户授权上架「文件」新版本。2026-12-18（用户要求五组一次做完）：1.0.10-beta.31（提交 920a4d5）macOS arm64 由 CI 50271745507 构建、Windows x64 本机构建，两个安装包内的设备程序都含出站入口；先推测试渠道（`verify-channel.mjs v1.0.10-beta.31` 两个平台通过）并放入下载站 `clients/1.0.10-beta.31/`，再上架文件 2.2.0：程序先传到 `plugins/org.anypath.business.files/2.2.0/` 并逐一核对，隔离目录中 2.1.0 运行时升级到 2.2.0 共享保留、`sync` 命令可用，从线上市场新装得到 2.2.0。Mac 未公证，Windows 无 Authenticode
- [ ] 5.3 （待用户试用）真机：Mac ↔ Windows 双向各建一个任务（Mac 同步 Windows 的文件夹，Windows 同步 Mac 的文件夹），检查实时性、删除同步、冲突、休眠唤醒后继续；Linux 服务器作为源。由用户试用

## 6. 去掉回收站（2026-12-20，design 第 9 节）

- [x] 6.1 先改测试：`files-service/service_test.go`（`TestOverwriteAndDelete`：覆盖和删除后共享目录不留副本，`/local/trash` 不存在；`TestClean`：早期的 `.anypath-trash` 被删除）、`sync_test.go`（对方删除、整夹删除、「用对方版本」后同步文件夹没有 `.anypath-trash`）；`files/local.test.mjs`（没有回收站，说明无法找回）、`files/sync.test.mjs`（对话框规则、「用对方版本」先确认）、`files/browser.test.mjs`（覆盖与删除的确认文字、提示「已从「NAS」删除」）。验收：Go 测试与三个界面测试先失败
- [x] 6.2 实现：删除 `trash.go`，新增 `clean.go`（只清理过期上传和早期回收站）；`service.go` 删除改为 `RemoveAll`、覆盖直接改名；`sync.go` 删除与「用对方版本」直接删除；去掉 `/local/trash` 与 `trash` 命令；界面去掉回收站一节并改文案，冲突先确认。验收：`go test -race -count=3 ./...`、`go vet ./...`；`files/test.mjs`、`local.test.mjs`、`sync.test.mjs`、`browser.test.mjs` 通过
- [x] 6.3 端到端：`scripts/files-smoke.mjs` 改为检查删除后共享与同步文件夹都没有 `.anypath-trash`；原先靠还原留下的两个大文件改为删除后直接放回，继续覆盖经限速转发的大文件同步。验收：`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 通过（2026-12-20，Linux 模拟设备：两条路径删除不留副本，对方删除的文件同步机也删除，源重启后 2.8 秒补上改动）
- [x] 6.4 上架「文件」2.3.0（只改 `files` 自己的文件，共用的 `main.js`、`logic.js`、`style.css` 未动，「网盘」不需重发；`index.html` 中改动的部分网盘组装时替换掉或不使用）。2026-12-20：五个程序（mac 未做 Developer ID 签名）放到 `plugins/org.anypath.business.files/2.3.0/` 并下载比对，签名指纹 `fd499c34…`；市场 `registry-v1.json`、`packages`、`plugins.html` 与使用指南 `docs.html` 已替换（备份 `/var/www/.anypath-portal-old-files-2.3.0-20261220-214730`）；plugins b705b7b 等、registry、docs 已推送。未真机验证

## 7. 「本机」两页改版（2026-12-20，design 第 10 节）

- [x] 7.1 先改测试：`files/local.test.mjs`（「我共享的」、规则收起、添加共享对话框与错误提示、默认只读、行菜单改方式与停止共享、窄屏返回；`SHOTS` 截图）、`files/sync.test.mjs`（左侧只有「同步到本机」一项并标状态、任务行「来自 … · 保存到 …」、立即检查在外、暂停与删除在「更多」、删除后显示空状态）、`files/browser.test.mjs`（浏览器没有「我共享的」「同步到本机」）。验收：`local`、`sync` 测试先失败（找不到「我共享的」「#sync-open」）
- [x] 7.2 实现：`index.html`、`main.js`（多页本机设置、顶栏「本机 / 页名」、任一浮层打开时暂停刷新）、`local.js`、`sync.js`、`style.css`、`product.js`；`drives/assemble.mjs` 改为替换「我共享的」。验收：`files/test.mjs`、`local`、`sync`、`browser` 与 `drives/local`、`downloads`、`browser` 测试通过；电脑与 400 宽截图人工查看
- [x] 7.3 上架文件 2.4.0、网盘 1.4.1（共用 `main.js`、`style.css` 改动）。2026-12-20：两个插件的五个程序上传后下载比对，签名指纹 `fd499c34…`；市场与使用指南已替换（备份 `/var/www/.anypath-portal-old-files-2.4.0-20261220-223315`）；plugins e073a12、registry、docs 已推送。未真机验证
- [x] 7.4 去掉「我共享的」页面上的「只读和读写有什么区别？」（用户要求）。先改 `files/local.test.mjs`（页面没有这段说明，对话框里有读写说明），失败后删除 `index.html` 中的段落。验收：`files/test.mjs`、`local`、`sync`、`browser`、`drives/local` 测试通过；文件 2.4.1 已上架（市场备份 `/var/www/.anypath-portal-old-files-2.4.1-*`），网盘组装时替换这一段，不受影响
