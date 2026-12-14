## 1. 服务端账号模式

- [x] 1.1 `cmd/server/accounts.go`、`cmd/server/platform.go`：读取 `ACCOUNTS_DATABASE`，建表（accounts、codes、sessions、write_keys、records.account），混合配置拒绝启动。先写 `cmd/server/accounts_test.go` 失败用例。验收：`go test ./cmd/server/...`
- [x] 1.2 `cmd/server/mail.go`：SMTP 发信（465 隐式 TLS 与 587 STARTTLS）和测试替身，密码取自 `SMTP_PASSWORD` 或 `SMTP_PASSWORD_FILE`。验收：单元测试中模拟 SMTP 服务收到纯文本验证码，且两种 TLS 方式都能握手
- [x] 1.3 注册、登录、退出、重置密码接口，验证码有效期/次数/单次使用，邮箱已注册时不泄露，未同意协议拒绝。验收：`go test` 覆盖规范中注册、登录、重置场景
- [x] 1.4 发送与登录限流（按邮箱、按 IP）。验收：`go test` 覆盖 429 与等待时间
- [x] 1.5 会话表与按会话路由，按账号懒创建 hub 和记录处理器，空闲释放。验收：`go test` 覆盖顺延、退出与改密后失效
- [x] 1.6 账号隔离：记录统一按 `account` 查询，写入密钥按摘要定位账号，配对 challenge 全局索引，`/ws/agent` 按密钥找账号，无设备返回 503 不回退。验收：`go test` 跨账号读写、AI 写入、设备连接用例
- [x] 1.7 写入密钥生成/重新生成接口与注销账号接口。验收：`go test` 覆盖旧密钥失效、注销后重新注册得到空空间；`go vet ./...`

## 2. 客户端

- [x] 2.1 `web/src/platform/account.tsx`：登录、注册（含协议勾选）、忘记密码页面与官方地址配置 `VITE_ACCOUNTS_URL`。先在 `web/accounts.test.mjs` 写失败用例。验收：`npm --prefix web run build`、`npm run platform:test`（含 `web/accounts.test.mjs`）
- [x] 2.2 `web/src/main.tsx`、`web/src/platform/transport.ts`：官方构建启动即打开账号空间并检查会话，账号模式登录页不提供本地空间入口，原生官方构建的“使用自建服务器”只显示空间管理、不含本地插件。验收：测试覆盖首次启动、已登录启动、自建入口
- [x] 2.3 退出与换号清理插件配置、插件私有数据、会话和配对；升级用户首次登录迁移本地插件配置。验收：测试覆盖退出与迁移场景
- [x] 2.4 设置页显示账号邮箱、写入密钥生成（只显示一次）、修改密码、注销账号。验收：测试覆盖写入密钥与注销流程
- [x] 2.5 Tauri 原生端：`anypath-space` 放行账号接口，注册与登录一样保存会话，注销账号与退出一样丢弃会话；官方构建启动即打开账号空间。验收：`cargo test -p anypath-space`、`cargo check --target x86_64-pc-windows-gnu`、`scripts/smoke.sh`
- [x] 2.6 `web/src-tauri/space/src/store.rs`、`web/src-tauri/src/workspace.rs`：macOS、Linux、Android 把会话存进应用数据目录 `sessions/`（目录 700、文件 600），退出与注销时删除。验收：`cargo test -p anypath-space`（`saved_sessions`）已通过、Windows `cargo check` 已通过。Client packages 运行 49301856466（build-v1.0.10-beta.2）已编译 macOS 双架构、Linux 双架构、Android 并通过

## 3. 文档与验收

- [x] 3.0 `docs/legal/terms.md`、`docs/legal/privacy.md` 定稿（生效日期 2026-12-14），由官网仓库 `legal.mjs` 渲染发布到 `https://anypath.org/terms`、`/privacy`，首页页脚加链接。验收：官网 `npm test`、线上两页返回 200
- [x] 3.1 `docs/decisions/0008-official-accounts.md`、`docs/platform.md`、`README.md` 账号模式部署说明与环境变量。验收：`npm run spec:check`
- [ ] 3.2 `scripts/smoke.sh` 增加账号模式：模拟 SMTP 注册、登录、两个账号隔离。验收：`scripts/smoke.sh`。目前由 `cmd/server/accounts_test.go`（真实 HTTP 与 SQLite）和 `mail_test.go`（模拟 SMTP 的两种 TLS 方式）覆盖，冒烟脚本尚未加入
- [x] 3.3 生产部署 `space.anypath.org`：DNS 仅解析不代理，Let's Encrypt 证书，`compose.space.yaml` 独立项目 `anypath-space`，nginx 所有反代关闭缓冲。验收：线上 `/workspace/info` 返回账号模式，未登录 `/api/records` 返回 401，线上验证码发送 204 且 60 秒内重发 429。发信暂用与 aiter 共用的 Cloudflare 令牌，需换成仅含 Email Sending 权限的专用令牌
- [ ] 3.4 真机验收：Windows、macOS、Android 注册、登录、退出清理、设备配对。受阻：1.0.10-beta.2 已发布到测试渠道，待用户实机验证
