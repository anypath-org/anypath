## 1. 程序（plugins 仓库 `terminal-service/`）

- [x] 1.1 先写 `remote_test.go`，再写 `remote.go`：服务器的校验与保存、读取 SSH 配置（含引用文件）、ssh 参数、会话名称分配、关闭确认、断线通知。验收：`go test ./...`、`go vet ./...`，Windows、macOS、Linux 由 CI 运行
- [x] 1.2 用真实的 sshd 和 tmux 核对：连接、断线后重连回到原画面、没有 tmux 时照常打开。验收：本机临时目录里运行的结果。结果（2026-12-26）：已写成程序测试，本机和 GitHub 的 Ubuntu 上通过；Windows、macOS 上只用系统的 ssh 测了连不上的情况

## 2. 界面（plugins 仓库 `terminal/`）

- [x] 2.1 「远程连接」菜单、添加与管理服务器、断线提示与重新连接。先写 `local.test.mjs`（假的 ssh）。验收：测试通过，宽窄与深浅色截图核对

## 3. 发行与真机验收

- [x] 3.1 插件 1.1.0 签名上架，更新 README。验收：公网内容与签名清单逐字节一致，市场目录不超过 1 MB。结果（2026-12-26）：已上架，公网内容核对一致，目录 793 KB
- [x] 3.3 添加服务器时可选密钥（`findKeys`、`settings.js`），先写测试；插件 1.1.1。验收：`go test ./...`、`local.test.mjs` 与三个系统的 CI 通过，公网内容核对一致。结果（2026-12-26）：已上架；macOS 上原有的窗口尺寸测试偶发失败一次，重跑通过
- [x] 3.5 修正「添加服务器」和「重命名」对话框无法用键盘输入（按键处理返回 false，取消了输入）；界面测试改为逐键输入。验收：测试先失败后通过，插件 1.1.2 公网内容核对一致。结果（2026-12-26）：已上架
- [ ] 3.4 Windows 上选择文件夹和保存文件的系统窗口归属主窗口，不再出现在其他窗口后面（`web/src-tauri/src/node.rs`），客户端 1.0.11-beta.11。验收：发布到测试渠道，Windows 真机上窗口出现在最前——真机由用户核对。进度（2026-12-26）：macOS arm64 与 Windows x64 已进测试渠道，等真机结果
- [ ] 3.2 Windows 真机：连接 Linux 服务器、中文、vim、改变窗口大小、断网后重连、保持会话。——用户本人操作

## 4. 传文件

- [x] 4.1 程序：另开一条 ssh，数据走管道、提问留在终端里；SFTP 列目录、上传、下载、取消（`terminal-service/files.go`、`pty_unix.go`、`pty_windows.go`）。先写 `files_test.go`（要密码的真实 SSH 服务端）。验收：Windows、macOS、Linux 上用系统的 ssh 通过
- [x] 4.2 界面：文件窗口、小终端里登录、传输进度、右键下载、拖放（`terminal/files.js`）。验收：`local.test.mjs` 通过，宽窄截图核对
- [x] 4.3 客户端不再拦截拖进窗口的文件，误拖到别处时不替换页面（`tauri*.conf.json`、`web/src/main.tsx`、`web/src/platform/web/bridge.ts`）。验收：`web/title-bar.test.mjs`；1.0.11-beta.13 进测试渠道，插件 1.6.0 上架。结果（2026-12-26）：客户端 Windows x64 与 macOS arm64（2e3d5e9）已进测试渠道，插件已上架，公网内容核对一致；程序测试在三种系统上通过，界面和拖放只在 Linux 的 Chromium 上测过
- [ ] 4.4 真机：Windows 上用密钥和密码的服务器各传一次，拖放。——用户本人操作
