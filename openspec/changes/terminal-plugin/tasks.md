## 1. 本体（主仓库）

- [x] 1.1 图标名单加入 `terminal`：先在 `packages/sdk-js/test.mjs` 写测试，再改 `web/src/platform/sdk.ts`、`modules.ts`（`internal/plugins/verify.go` 没有名单，不用改）。验收：测试和 `pnpm --dir web run build` 通过
- [x] 1.2 插件页面加载完后由宿主把键盘焦点交给它（隔离框架不能自己取得焦点），正在输入时除外：`web/src/platform/web/panel.tsx`。验收：`web` 的插件浏览器测试通过，终端打开后直接能打字
- [x] 1.3 签名包里的大页面用 gzip 存放：先写 `packages/sdk-js/test.mjs`、`internal/plugins/verify_test.go` 的失败测试，再改 `sign.mjs`、`web/src/platform/sdk.ts`、`internal/plugins/verify.go`。验收：测试通过，过长、损坏和重复的页面被拒绝，加入终端后市场目录不超过 1 MB

## 2. 终端程序（plugins 仓库 `terminal-service/`）

- [x] 2.1 会话：伪终端（`pty_unix.go`、`pty_windows.go`）、shell 列表、环境、当前目录、结束整组进程。验收：`go test ./...`，Windows、macOS 由 CI 运行
- [x] 2.2 输出缓冲：长请求、截断重放、模式恢复、限速，先写测试。验收：同上
- [x] 2.3 设置、常用命令、布局、代理、剪贴板、打开网址。验收：同上
- [x] 2.4 提醒：忙碌判断、响铃识别、正在看的不提醒。验收：同上

## 3. 界面（plugins 仓库 `terminal/`）

- [x] 3.1 `vendor.js` 打包与许可；标签、终端、菜单、搜索、右键菜单、设置。先写 `local.test.mjs`（真实程序与 shell，宿主的内容策略）。验收：测试通过，宽窄与深浅色截图核对
- [x] 3.2 分屏、常用命令、走代理、启动目录。验收：同上
- [x] 3.3 构建五个目标，README，CI 在 Windows、macOS、Linux 上运行程序测试。验收：工作流通过

## 4. 发行与真机验收

- [x] 4.1 发布客户端测试版（macOS arm64、Windows x64），再上架插件。验收：公网内容与签名清单逐字节一致。结果（2026-12-23）：客户端 1.0.11-beta.7（f45ce26）进测试渠道，插件 1.0.0 带五个目标上架；市场目录 788 KB，1.0.10 正式版的代码仍能读取它，只忽略不支持的包；程序测试在 GitHub 的 Windows、macOS、Linux 上通过，界面测试只在 Linux 的 Chromium 上运行
- [x] 4.3 终端配色：`terminal/themes.js`、设置里的预览与选择、`settings.go` 的 `theme`。先写测试。验收：`local.test.mjs` 通过（含每种配色的文字对比度不低于 4.5），宽窄与深浅色截图核对。结果（2026-12-26）：插件 1.2.0 已上架，公网内容核对一致
- [x] 4.4 首页：打开插件先选本机终端或服务器，不再自动打开默认终端（`terminal/main.js`、`index.html`）。先写测试。验收：`local.test.mjs` 通过，宽窄与深浅色截图核对。结果（2026-12-26）：插件 1.3.0 已上架，公网内容核对一致
- [x] 4.5 新界面：首页搜索与直接连接、服务器列表、图标工具、底部状态栏（`terminal/main.js`、`index.html`、`style.css`，`terminal-service/remote.go`、`service.go`）。验收：`local.test.mjs` 通过，宽窄与深浅色截图核对，程序测试在 Windows、macOS、Linux 上通过。结果（2026-12-26）：插件 1.4.0 已上架，公网内容核对一致；界面测试只在 Linux 的 Chromium 上运行
- [x] 4.6 铺满页面：宿主的 `anypath.titleBar`（`web/src/platform/web/panel.tsx`、`bridge.ts`、`web/src/style.css`），终端标签栏移到标题栏那一行（插件 `terminal/style.css`、`main.js`）。先写测试 `web/title-bar.test.mjs`。验收：该测试、现有界面测试和 `local.test.mjs` 通过，截图核对宽窄窗口；客户端 1.0.11-beta.12 进测试渠道后上架插件 1.5.0。结果（2026-12-26）：客户端 Windows x64 与 macOS arm64（090506a）已进测试渠道，插件已上架，公网内容核对一致；界面只在 Linux 的 Chromium 上测过，拖动窗口和按钮对齐等真机核对（见 4.2）
- [x] 4.7 去掉底部状态栏：地址和会话名称移到标签的说明里，行列数只在改变大小时显示（`terminal/main.js`、`index.html`、`style.css`）。验收：`local.test.mjs` 通过，截图核对。结果（2026-12-26）：插件 1.6.1 已上架，公网内容核对一致
- [ ] 4.2 真机：打字手感、中文输入法、快捷键、vim 和 Claude Code 等全屏程序、WSL、提醒。——用户本人操作
