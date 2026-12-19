## Why

服务器上运行 `anypath-agent login` 目前要在终端里输入账号邮箱和密码。用户希望和 Codex CLI、Claude CLI 一样：终端给出一个授权链接，在任意已登录的浏览器里确认即可，终端不接触密码。

## What Changes

- `anypath-agent login` 默认改为浏览器授权：向空间申请授权，打印 `<空间地址>/device?code=XXXX-XXXX` 链接和确认码（10 分钟有效），轮询等待；确认后取得设备凭据并保存，拒绝或过期则报错退出。`-password` 保留原来的邮箱密码登录。旧服务端不支持时提示改用 `-password`。
- 服务端新增四个接口（不需登录的两个只给申请方，确认需会话）：
  - `POST /api/device/authorize`：设备提交名称与平台，得到确认码、仅设备持有的轮询密钥、有效期和轮询间隔。
  - `POST /api/device/poll`：设备用轮询密钥查询；确认后**此时**才创建设备并返回凭据，只发一次。
  - `POST /api/device/lookup`：已登录用户按确认码查看申请（设备名称、平台、申请 IP、时间）。
  - `POST /api/device/decide`：已登录用户允许或拒绝。
- 申请只存在内存，10 分钟过期，按 IP 限制申请次数、按账号限制错误确认码次数，待处理申请总数有上限。确认后的设备登录照常发送新设备提醒邮件、通知账号内客户端刷新设备列表。
- 空间网页新增 `/device` 页：未登录先显示登录表单，登录后显示申请详情与「允许 / 拒绝」，并提示「只确认你自己刚在终端里发起的请求」。

不改变的：设备凭据格式与权限、20 台设备上限、`POST /api/device/login`、客户端登记设备的方式。

## Capabilities

### Modified Capabilities

- `device-mesh`：新增「浏览器授权设备登录」要求。

## Impact

- 服务端：`cmd/server/devices.go`、`cmd/server/accounts.go`（路由、janitor 清理），测试 `cmd/server/devices_test.go`
- 设备程序：`cmd/agent/device.go`，测试 `cmd/agent/device_test.go`
- 网页：`web/src/main.tsx`、新增 `web/src/platform/authorize.tsx`、`web/src/style.css`，测试 `web/accounts.test.mjs`
- 文档：`docs/platform.md`、`docs/setup.md`（如有登录说明）
- 官方空间与自建空间同一实现，无配置差异，不涉及 0012 差异表。服务端需重新部署后浏览器授权才可用；部署前先与用户确认线上更新流程。
