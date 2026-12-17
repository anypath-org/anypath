## Why

设备名称只在加入账号时取一次：电脑用主机名，Android 用型号（如 `BRT-AN00`），之后无处可改。用户希望在首页给设备改名。

## What Changes

- 服务端新增 `POST /api/devices/{id}/name`，请求体 `{"name": "..."}`。会话可改本账号任一设备，设备凭据只能改自己；名称规则与登记时相同（1–48 个字符、无控制字符、首尾无空白）。成功返回 204 并通知账号内客户端刷新设备列表。不存在或属于其他账号的设备返回 404。
- 原生客户端的空间传输放行 `devices/{id}/name`（与 `revoke` 同样只接受 32 位小写十六进制 ID）。
- 首页每张设备卡片（含本机）的「···」菜单增加「重命名」，在卡片内直接编辑：回车或「保存」提交，Esc 或「取消」放弃，名称去掉首尾空白，空名不提交。本机菜单只有重命名，不提供移除（本机仍通过退出登录离开账号）。
- 改名只改账号里的显示名称；组网主机名仍是设备 ID，重新连接沿用已存设备，不会被主机名覆盖。

不改变的：设备登记、吊销、组网、设备凭据权限及新设备提醒邮件。

## Capabilities

### Modified Capabilities

- `device-mesh`：新增「设备改名」要求。

## Impact

- 服务端：`cmd/server/accounts.go`、`cmd/server/devices.go`，测试 `cmd/server/devices_test.go`
- 客户端：`web/src-tauri/space/src/lib.rs`（测试 `tests.rs`）、`web/src/platform/devices.tsx`、`web/src/style.css`，测试 `web/accounts.test.mjs`
- 文档：`docs/platform.md` 中首页设备的说明
- 官方空间与自建空间同一实现，服务端需重新部署后客户端的改名才可用；旧服务端返回 404/405 时客户端显示错误。
