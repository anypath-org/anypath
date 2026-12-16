## 1. 服务端配置

- [x] 1.1 `internal/config`：TOML 配置文件加载、环境变量覆盖、`_file` 密钥。先写 `internal/config/config_test.go`。验收：`go test ./internal/config/...` 覆盖规范「配置文件」「环境变量覆盖」
- [x] 1.2 `cmd/server`：旧模式配置项启动即报错并提示迁移；删除 `platform.go`、`auth.go` 及测试。验收：`go test ./cmd/server/...` 覆盖规范「旧配置启动」，`go vet ./...`

## 2. 发信、注册与账号

- [x] 2.1 发信可选、注册策略、邮件使用空间名称；未配置发信时注册与找回返回 403、跳过新设备提醒。验收：`go test` 覆盖规范「未配置发信」「配置发信并开放注册」
- [x] 2.2 `account add|reset|list|remove` 子命令，密码不经命令行参数，`reset`/`remove` 失效会话与设备并删除节点。验收：`go test` 覆盖规范「添加第一个账号」「重置密码」
- [x] 2.3 `/workspace/info` 新字段（名称、注册、找回、组网），移除 `pairing`。验收：`go test` 断言各配置组合的声明

## 3. 中继与组网

- [x] 3.1 由 `[[relays]]` 生成 DERP 地图、启动与 `SIGHUP` 重新生成；验证 Headscale 0.29 的 `paths` 刷新行为并据此定稿。验收：`go test` 覆盖地图生成；`TestHeadscaleLive` 扩展覆盖规范「增加中继」
- [x] 3.2 控制面配置不完整时 `mesh` 声明为假；`anypath-server check`。验收：`go test` 覆盖规范「控制面配置缺失」
- [x] 3.3 `compose.yaml` 改为账号模式加 Headscale，`deploy/headscale/config.yaml` 模板化，`compose.space.yaml` 加 DERP 地图卷。验收：本机 compose 起两台模拟设备，未配置中继时覆盖规范「默认中继」
  - 2026-12-16 本机：`compose.yaml` 加本地证书覆盖（Caddy `local_certs`，nip.io 域名）起栈；服务端健康后 Headscale 启动并读到空地图；未放 API 密钥时组网降级未启用，放入后 `check` 全部通过；`account add` 的账号经 Caddy 登录，未配置发信时注册验证码返回 403；`TestMeshLive` 以 `TS_DEBUG_ALWAYS_USE_DERP=true` 强制走中继，两台设备经空间自带中继取回文件（route=relay）。注意配置文件须对 65534 可读。

## 4. 客户端

- [x] 4.1 `accountMode` 按 `/workspace/info` 判断；登录页按 `register`、`reset` 显示入口；移除旧用户名登录，旧服务端提示升级。先写失败测试。验收：`web/accounts.test.mjs`、`web/onboarding.test.mjs` 覆盖规范「自建空间登录」「未配置发信」，`npm run platform:test`
- [x] 4.2 设备节点按空间运行（任何空间登记设备，`mesh` 为真时入网），「我的设备」说明未启用组网。验收：`npm run platform:test` 覆盖规范「未启用组网的空间」；「自建空间组网」由 3.3 的本机 compose 与 `TestMeshLive` 覆盖
  - 「空间隔离」：节点目录与设备凭据按空间来源分开（`node_dir` 以来源哈希），不同空间是不同服务端与 Headscale；同一台电脑分别登录两个真实空间的验证移到 6.2 真机项。`scripts/smoke.sh` 已改为账号模式（命令行添加账号、邮箱登录），原生冒烟同步更新

- [x] 4.3 按 design.md 决策 9 消除官方分支：空间名称、协议链接配置化、所有空间默认检查官方市场、离开按钮统一为「切换空间」；`accountsServer` 只用于默认空间地址。验收：`web/accounts.test.mjs` 以同一组断言分别跑官方空间和配置等价的模拟自建空间，覆盖规范「同一功能」「默认空间」；`rg accountsServer web/src` 只剩默认空间相关用法

## 5. 文档与其他变更

- [x] 5.1 README（中英文）、`docs/platform.md`、`docs/setup.md`：自建部署（配置文件示例、发信、账号命令、开放端口、检查命令）与旧模式迁移说明。验收：`npm run review`
- [x] 5.2 按 design.md 决策 10 修改 `device-mesh`、`official-accounts`、`workspace-onboarding`、`bundled-workspaces` 中相关需求。验收：`npm run spec:check`

## 6. 验收与发布

- [x] 6.1 `npm run check`、`npm run platform:test`、`scripts/smoke.sh`（`ANYPATH_NATIVE_SMOKE=1`）通过；对照规范逐条核对
  - 2026-12-16：`npm run check`、`npm run platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`（含 native_smoke）、`node scripts/client-release.test.mjs`、`node scripts/official-release.test.mjs`、`npm run review` 全部通过。
  - 规范核对：「同一功能」accounts.test 同一组断言跑官方与自建；「默认空间」accounts.test 原生官方构建；「旧配置启动」`TestServerConfig`；「配置文件」「环境变量覆盖」`internal/config`；「未配置发信」`TestMailOptional` 与 onboarding；「配置发信并开放注册」`TestMailUsesSpaceName` 与 accounts.test；「添加第一个账号」「重置密码」`TestAccountCommand` 与本机 compose；「自建空间登录」「未启用组网的空间」onboarding；「默认中继」「自建空间组网」本机 compose 加 `TestMeshLive`（强制中继）；「增加中继」`TestRelayReloadLive`（Headscale 0.29.8 本机容器）；「控制面配置缺失」`TestCheckCommand`、`TestSpaceInfo`；「中继全部不可用」由既有服务器转发测试 `TestDevicesOnlineAndRelay` 覆盖。「空间隔离」待 6.2 真机。
- [ ] 6.2 官方部署切换到新服务端并更新 Headscale DERP 配置（用户授权后），`TestMeshLive` 通过；真机在一个自建空间中两台设备互访。验收：结果记录于此，未覆盖平台注明
  - 2026-12-16（用户授权）：官方空间 `anypath-space` 已按新 `compose.space.yaml` 重建（提交 8af1e7d）。切换前备份账号库到 `~/.local/share/anypath/backup/space-accounts-20261216-113751.db`，并用备份副本预检新镜像。`/workspace/info` 现声明 `name`、`register`、`reset`、`mesh` 与协议链接；`server check` 通过（发信可连、控制面正常、使用自带中继）；`TestMeshLive` 对线上控制面通过（直连）。旧项目 `anypath`（17842）未动，`/ws/releases*` 订阅仍在其上。仍未完成：真机在自建空间两台设备互访、旧项目的去留。
  - 未执行，需用户授权。切换前注意：线上旧项目 `anypath`（`anypath-server-1`，127.0.0.1:17842）仍是单管理员模式，服务 `ap.rd.geemii.com` 和 releases.anypath.org 的 `/ws/releases`、`/ws/releases/beta`，用新镜像重建会拒绝启动；需先把这两条订阅指向官方空间（17843，同样提供 `/ws/releases*`），并决定 `ap.rd.geemii.com` 的去留。官方空间按新 `compose.space.yaml` 重建会新增 `derp` 卷、健康检查、`NAME`、协议链接与 Headscale 区域名环境变量（区域代码与名称保持 `sg`、`AnyPath Singapore`）；邮件署名由「AnyPath / https://anypath.org」变为空间名称。
