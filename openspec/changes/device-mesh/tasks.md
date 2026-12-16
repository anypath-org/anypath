## 0. 技术验证（不改正式代码，结论写回 design.md）

- [x] 0.1 本机临时目录部署锁定版本的 Headscale 与 `derper`，两个用户、访问策略按用户隔离。验收：同用户节点互通，跨用户节点不通
- [ ] 0.2 最小 `tsnet` 程序（Linux 服务器、Windows、macOS）提供 Range 文件服务，测直连率、IPv6 直连、中继吞吐和 1080p 拖动。验收：记录各网络组合的路径和速率
- [ ] 0.3 Android：Go `c-shared` 库经 Tauri 插件加载，Kotlin 注入网络接口，前台入网并读取桌面文件，切后台再恢复。验收：真机记录入网耗时、恢复耗时和是否需要 VPN 权限
- [ ] 0.4 内地中继：阿里云按流量计费主机部署 `derper` 并开启客户端校验。验收：国内两台无法直连的设备经内地中继传输。受阻：需用户开通主机并完成 ICP 备案
- [ ] 0.5 根据 0.2–0.4 确定转发限速、月流量上限和中继告警阈值，写入 design.md
- [ ] 0.6 撤除临时测试环境：DNS `mesh-test.anypath.org`、nginx `anypath-mesh-test.conf` 与证书、GCP 防火墙规则 `anypath-mesh-test` 与实例标签、`/var/www/anypath-mesh-test`、`~/mesh-spike` 下的 Headscale 与测试节点进程。验收：域名不再解析，防火墙规则不存在，进程已停止

## 1. 多设备与设备登录

- [x] 1.1 `cmd/server/devices.go`：`devices` 表、按设备保存连接（附属进程配对保持原 `hub`，见 design.md）。先写 `cmd/server/devices_test.go`。验收：`go test ./cmd/server/...` 覆盖两台设备同时在线、跨账号 404
- [x] 1.2 `POST /api/device/login`、设备凭据摘要、限流、新设备提醒邮件、凭据只能访问设备接口、改密码与注销后失效。验收：`go test` 覆盖规范“无界面设备登录”三个场景
- [x] 1.3 设备列表与吊销接口，吊销断开连接。验收：`go test` 覆盖吊销后立即离线、凭据失效
- [x] 1.4 `cmd/agent`：`login`、`share`、`run`、`logout`、`node` 子命令，凭据文件 0600，systemd 单元示例 `deploy/anypath-agent.service`。验收：`go test ./cmd/agent/...`；本机模拟账号服务器登录并保持在线
- [x] 1.5 `web/src`：「我的设备」页列表、吊销、浏览共享目录；原生端登录后由宿主登记设备（`node_join`），退出时吊销本机。`web/accounts.test.mjs` 覆盖。验收：`npm run platform:test`、`npm --prefix web run build`

## 2. 组网控制面与中继

- [x] 2.1 `cmd/server/mesh.go`：Headscale API 客户端、账号对应用户、`POST /api/mesh/join` 一次性密钥、吊销/注销删除节点。用模拟 Headscale 写测试。验收：`go test` 覆盖密钥一次性、跨账号隔离、吊销删除节点
- [x] 2.2 `compose.space.yaml`：Headscale（内置海外中继），管理 API 仅在 compose 网络，配置 `deploy/headscale/` 不含密钥；`docs/platform.md` 部署说明。验收：容器以仓库配置启动，`TestHeadscaleLive` 通过；生产部署后 `TestMeshLive` 经公网中继通过
- [ ] 2.3 内地中继部署说明与 DERP 地图。验收：同 0.4。受阻：依赖 0.4

## 3. 设备节点与服务

- [x] 3.1 `internal/mesh`：`tsnet` 封装、入网、状态目录、`WhoIs` 同账号校验。验收：`go test ./internal/mesh/...`（两个内存节点经测试控制面互通，跨用户拒绝）
- [x] 3.2 只读文件服务：共享根目录、`os.Root`、Range、越界与符号链接拒绝；`anypath-agent share add/remove/list`。验收：`go test` 覆盖规范“只读文件服务”三个场景。（后由 `file-plugins` 6.1 移除，需求改为「设备服务入口」）
- [x] 3.3 本机代理：随机端口与令牌、组网优先、3 秒退回转发、选路缓存。验收：`go test` 覆盖规范“本机代理与选路”三个场景
- [x] 3.4 `cmd/server`：`/api/devices/{id}/svc/...` 转发、按账号限速与月流量上限。验收：`go test` 覆盖 Web 访问与超限 429
- [x] 3.5 macOS、Linux 桌面打包 Go 附属进程，`package-client.sh` 交叉编译，`docs/releasing.md` 同步。验收：Client packages 全平台构建通过，安装包内含设备程序
- [ ] 3.6 Android：Go `c-shared` 库 `libanypathnode.so`、Rust 宿主 `dlopen`、Go 内 `getifaddrs` 接口枚举、前后台停止与恢复。验收：Client packages Android 构建通过；真机执行规范“多平台设备节点”两个场景。进度：Client packages 构建通过，APK 含 `libanypathnode.so`；真机场景未测（本机无 KVM），待用户实测
- [x] 3.7 `web/src`：本机共享目录设置（桌面），桌面经 `node` 事件、Android 经轮询更新状态。验收：`npm run platform:test`、`npm --prefix web run build`。插件 `devices` 权限移至远程播放插件变更（见 design.md）

## 4. 验收

- [x] 4.1 `go test ./...`、`go vet ./...`、`npm run check`、`npm run spec:check`、`scripts/smoke.sh`
- [ ] 4.2 真机：服务器 + Windows + macOS + Android 同账号互访共享文件，分别记录直连、中继和转发路径。生产控制面与公网中继已由 `TestMeshLive` 验证（2026-12-15），客户端真机待用户实测
- [x] 4.3 `NOTICE` 增加 Tailscale 与 Headscale 许可，`npm run review` 通过
