## 1. 本体：原生插件通知（主仓库）

- [x] 1.1 清单校验允许原生插件声明 `notifications`，图标加入 `mail`：先在 `internal/plugins/verify_test.go`、`packages/sdk-js/test.mjs` 写测试，再改 `verify.go`、`web/src/platform/sdk.ts`、`modules.ts`。验收：测试通过
- [x] 1.2 设备程序解析标准输出的通知请求，核对权限、授权和频率，发出 `notice` 事件（`internal/plugins/host.go`、`cmd/agent/host.go`）；授权变化不重启程序。验收：`go test ./internal/plugins ./cmd/agent`
- [x] 1.3 本机请求并行处理（`cmd/agent/host.go`）。验收：一个请求未返回时另一个能完成的测试
- [x] 1.4 客户端原生层显示通知（`web/src-tauri/src/node.rs`），页面传递授权（`native.ts`）。验收：`web/plugin-background.test.mjs` 核对传递的授权，Rust 测试与检查通过
- [x] 1.5 文档：`docs/platform.md`、决策 0013 补充。验收：`pnpm run spec:check`

## 2. 邮件程序（plugins 仓库 `mail-service/`）

- [x] 2.1 账号保存与加密、预设、代理连接。验收：`go test ./...`
- [x] 2.2 收信：文件夹、分页、标记、移动、删除、搜索、自动重连、ID 命令，用内存 IMAP 服务器测试。验收：同上
- [x] 2.3 看信：编码、正文、信内图片、附件、HTML 清理，含恶意样本。验收：同上
- [x] 2.4 写信：MIME、密送、回复头、附件、发送、存档去重、草稿，用本机 SMTP 服务器测试。验收：同上
- [x] 2.5 新邮件提醒：IDLE 与轮询、不重复、合并。验收：同上
- [x] 2.6 Outlook 授权：PKCE、回环监听、更新令牌、撤销，用模拟授权服务器测试。验收：同上
- [x] 2.7 许可清单拒绝 GPL/LGPL。验收：`node licenses.mjs --check`

## 3. 界面与构建（plugins 仓库 `mail/`）

- [x] 3.1 界面：账号、文件夹、列表、看信、写信、设置。先写 `local.test.mjs`（真实程序 + 模拟邮箱服务器）。验收：测试通过，宽窄与深浅色截图核对
- [x] 3.2 构建五个目标，README，CI 在 Windows、macOS 上运行程序测试。验收：工作流通过

## 4. 发行与真机验收

- [x] 4.1 发布客户端测试版（macOS arm64、Windows x64），再上架插件。验收：公网下载内容与签名清单逐字节一致。结果（2026-12-23）：客户端 1.0.11-beta.6 进测试渠道，插件 1.0.0 带五个目标上架，程序测试在 GitHub 的 Windows、macOS、Linux 上通过
- [ ] 4.2 用户注册微软应用并提供应用编号，编入程序后发新版本。受阻：等应用编号
- [ ] 4.3 真机：QQ、163、Gmail 等真实账号收发、附件、提醒，Windows 与 macOS。——用户本人操作
