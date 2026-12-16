## Why

去掉本地空间后，自建服务器空间仍运行单管理员或多工作空间模式：没有多设备、没有设备组网，插件下架后几乎只剩登录。用户决定自建空间与官方空间使用同一套账号模式，发信经环境变量或配置文件配置，中继节点作为空间配置在连上空间后下发，空间服务器必须能被直接访问（[0012](../../../docs/decisions/0012-space-boundary.md)）。

## What Changes

- **BREAKING** 服务端只保留账号模式，移除单管理员模式（`ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`、`ADMIN_KEY`）和多工作空间模式（`WORKSPACES_FILE`）及相关的配对；空间邀请与扫码加入只携带名称和地址，保留。
- 新增配置文件（`ANYPATH_CONFIG` 指向的 TOML），与环境变量是同一组配置项，环境变量优先。新增空间名称、注册策略和中继列表配置。
- 发信变为可选：未配置时关闭公开注册，用 `anypath-server account add|reset|list|remove` 管理账号；配置后可开放注册和找回密码。邮件文案使用空间名称，不再写死「官方空间」。
- 设备组网在任何启用了组网的空间可用：中继列表来自空间配置，由控制面下发；未配置时使用空间服务器自带中继。自建部署的 compose 带上 Headscale。
- 客户端按 `/workspace/info` 声明识别账号空间和组网能力，任何账号空间都有登录、注册（按策略）、设备和组网；设备节点按空间运行。
- 官方空间与自建空间一致：消除客户端按官方地址的分支（空间名称、协议链接、官方市场默认检查、离开按钮），差异只来自配置；确需不一致须经用户确认并记入 0012 差异表。
- 起点检查：`anypath-server check` 检查公网地址、控制面和中继配置，组网不满足条件时服务端不声明组网能力。

## Capabilities

### New Capabilities
- `space-server`: 空间服务端的运行模式、配置来源、发信与注册策略、命令行账号管理、客户端对空间能力的识别。
- `space-mesh`: 空间内设备组网的中继配置与下发、服务器可直接访问的要求、客户端按空间运行设备节点。

### Modified Capabilities
（无。官方账号与设备组网的需求在未归档的 `official-accounts`、`device-mesh` 变更中，见 design.md「其他变更」。）

## Impact

- Go：`cmd/server`（`main.go`、`accounts.go`、`mail.go`、`mesh.go`，删除 `platform.go`、`auth.go` 及相关测试，新增配置加载与 `account`、`check` 子命令）、`internal/config`。
- 部署：`compose.yaml` 改为账号模式加 Headscale，`deploy/headscale/` 的中继改由生成的 DERP 地图提供；官方 `compose.space.yaml` 可沿用环境变量。
- 客户端：`web/src/main.tsx`、`web/src/platform/transport.ts`（`accountMode` 不再只比较官方地址）、`web/src/platform/account.tsx`、`web/src/platform/devices.tsx`、`web/src/platform/workspaces.ts`（读取并缓存空间声明）。
- 文档：README、`docs/platform.md`、`docs/setup.md`。
- 依赖 `remove-local-space`；`file-plugins` 的服务发布条件改为「空间启用了设备组网」。
