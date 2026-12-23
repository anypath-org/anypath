## Why

用户希望在 AnyPath 里收发邮件（2026-12-23）。方案按四个阶段估算过成本，用户确定做前三个：基础收发、新邮件提醒、Outlook 登录。手机端以后再定。

## What Changes

- 新增官方原生插件「邮箱」`org.anypath.business.mail`，在电脑上添加多个邮箱账号，收信、看信、搜索、写信、回复、转发和处理附件。
- 预设 QQ、163、126、iCloud、Gmail、Outlook，其他邮箱手动填写 IMAP 和 SMTP 服务器。
- 收件箱有新邮件时弹出系统通知，可按账号关闭。
- Outlook 用微软授权登录（OAuth 2.0），不需要也不保存微软密码。
- 本体允许原生插件显示系统通知（权限 `notifications`），不要求后台网页实例。图标名单加入 `mail`。
- 本体并行处理原生插件的本机请求，一个插件联网慢时不影响其他插件。

## 不在本变更内

- 手机和浏览器上查看邮件，跨设备同步账号。
- Gmail 的「用 Google 登录」（需要 Google 审核），Gmail 用应用专用密码。
- 日历、联系人、过滤规则、邮件签名、富文本编辑、加密邮件、POP3、Exchange 专有协议。
- 离线保存邮件：邮件留在邮箱服务器，看的时候再取。

## Capabilities

### New Capabilities

- `mail-plugin`：账号、收信、看信、写信、附件、提醒和 Outlook 登录。
- `native-plugin-notices`：原生插件的程序经宿主显示系统通知。

### Modified Capabilities

（无。网页插件的通知仍在未归档的 `pomodoro-plugin` 中，行为不变。）

## Impact

- 主仓库：`internal/plugins/`（清单校验、宿主）、`cmd/agent/host.go`、`web/src-tauri/src/node.rs`、`web/src/platform/`（清单校验、图标、权限文字）、SDK、`docs/platform.md`、决策 0013 的补充。服务端不变，不涉及官方空间差异（0012）。
- plugins 仓库：新增 `mail/`（界面）和 `mail-service/`（Go 程序）。
- 发行：先发支持新清单的客户端，再上架插件。
- 外部条件：Outlook 登录需要用户在微软后台注册一个应用（免费），得到应用编号后才能启用。
