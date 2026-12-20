## 1. 首页即时显示

- [x] 1.1 先在 `web/accounts.test.mjs` 断言：模拟代理延迟返回某设备时该设备显示「连接中」，其他设备照常显示；离开首页再回来时立即显示上次的连接方式。确认失败后改 `web/src/platform/devices.tsx`、`web/src/platform/services.ts`（逐台回调）、`web/src/style.css`。验收：测试通过，`pnpm --dir web run build`、`pnpm --dir web run lint`

## 2. 准确标注连接方式

- [x] 2.1 先写 `internal/mesh/path_test.go`：假客户端无 `CurAddr`、探测返回直连地址时判为 `direct`；探测经中继时为 `relay`；30 秒内不重复探测。确认失败后新增 `internal/mesh/path.go`，`proxy.go` 改在 `ModifyResponse` 中标注。验收：`go test ./internal/mesh`
- [x] 2.2 `internal/mesh/node_test.go` 增加两节点集成测试：入网后首个请求即标为 `direct`，重复多轮。验收：`go test ./...`、`go vet ./...`

## 3. 检测连接

- [x] 3.1 先在 `internal/mesh/node_test.go` 写 `/net/{id}` 测试（直连、对端不在组网、缺少令牌、非法 ID）以及 `/svc/info` 的 `firewall` 字段（以可替换的检查函数模拟 Windows），确认失败后实现 `internal/mesh/path.go`、`internal/mesh/firewall_windows.go`、`internal/mesh/firewall_other.go`。验收：`go test ./...`、`go vet ./...`、`GOOS=windows go vet ./internal/mesh`
- [x] 3.2 先在 `web/accounts.test.mjs` 写「检测连接」：模拟代理返回经中继、同一局域网、对端 `firewall: missing`，断言结果文案与处理办法、卡片更新；直连结果；对端不在组网；本机卡片与 Web 版菜单没有该项。确认失败后改 `web/src/platform/devices.tsx`、`web/src/style.css`。验收：测试通过，`pnpm --dir web run build`、`pnpm --dir web run lint`
- [x] 3.3 修正「同一局域网」误判并识别代理虚拟网卡：先把 `internal/mesh/path_test.go` 的假客户端改成与真实一致（状态里没有对端地址，对端地址经 `WhoIs` 给出），加入用户手机的真实地址，确认 `LAN:false` 失败；`path.go` 改用 `WhoIs` 的 `Node.Endpoints`，排除 `198.18.0.0/15` 并报告 `selfTun`、`peerTun`；`web/accounts.test.mjs` 先断言指名的 TUN 提示并确认失败，再改 `devices.tsx`。验收：`go test ./...`、`go vet ./...`、`node web/accounts.test.mjs`
- [x] 3.4 按用户反馈把检测结果从卡片内面板改为弹窗（复用 `Overlay` 与安装确认框样式）：设备图标与名称、结论（绿点直连 / 黄点中继或转发）、地址或中继区域与延迟、「可能的原因与处理」列表，底部「重新检测」「完成」，Esc 与遮罩可关闭。先把 `web/accounts.test.mjs` 改为按弹窗断言并确认失败，再改 `web/src/platform/devices.tsx`、`web/src/style.css`。验收：测试通过，看过 1120 宽与 390 宽截图

## 4. Windows 防火墙

- [x] 4.1 新增 `web/src-tauri/windows/hooks.nsh`，在 `web/src-tauri/tauri.windows.conf.json` 配置 `installerHooks`。验收：用 `makensis` 编译一个引入该钩子的最小脚本无错误；`docs/releasing.md` 记录安装与更新时的 UAC 询问

## 5. 文档与验收

- [x] 5.1 更新 `docs/platform.md` 首页设备说明。验收：`pnpm run check`
- [x] 5.2 `pnpm run platform:test`、`pnpm run spec:check`、`pnpm run review`，查看电脑和手机宽度的检测结果截图
- [ ] 5.3 真机：Android 回到首页不闪「在线」；同一局域网的 Windows 设备显示「直连」或检测给出原因；Windows 安装时出现一次 UAC 并添加规则（需打包）

## 记录

- 2026-12-20：1.1 的实现先于测试写成（用户最初只报首页闪「在线」）；补测试后撤下实现确认测试在「连接中」断言处失败，恢复后通过。首轮旧代码运行在 `web/accounts.test.mjs:449`（设备授权页读取过早）偶发失败一次，与本变更无关，重跑通过。
- 2026-12-20：2.1、3.1 的单元测试与集成测试均先确认失败（未定义 / 404 / 缺少 `firewall` 字段）。旧代码下 `TestFirstRequestDirect` 第 0 轮即标为 `relay`，复现了用户看到的误标；改后连续 3 次运行、每次 4 轮均为 `direct`。
- 2026-12-20：`npm run check`（含 `go test ./...`、`go vet ./...`、lint、`spec:check`、`workflow:test`）、`npm run platform:test`、`npm run review`、`scripts/smoke.sh` 通过；`GOOS=windows go vet ./internal/mesh` 与 Windows amd64 设备程序交叉编译通过。看过 1120 宽与 390 宽的检测结果截图，结果面板改为卡片下方整行显示。
- 4.1：`makensis` 3.11 编译引入钩子的最小脚本通过；未做完整 Windows 打包，`installerHooks` 的路径解析与 UAC 行为未在 Windows 上验证。`netsh` 规则名不含空格，避免命令行引号问题。
- 5.3 未做：没有真机验证（Windows、Android）。防火墙是否就是用户设备无法直连的原因尚未确认，需在真机上用「检测连接」查看。
- 2026-12-20：`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 中网页冒烟与 Rust `native_smoke` 通过；随后的 `scripts/files-smoke.mjs` 在 `anypath-agent login` 处失败（「授权已过期」）。该脚本仍从标准输入传邮箱和密码，而 f4b12bf 起登录改为浏览器授权，与本变更无关，未修复；因此原生插件经代理的双设备文件链路本次未跑通。
- 2026-12-20（用户「发吧」）：rebase 到 pnpm 迁移后的 main，`pnpm run check`、`pnpm run platform:test`、`client-release.test.mjs`、`official-release.test.mjs` 通过，以 1.0.11-beta.1（提交 0bd0f4a）发布测试版：GitHub 构建 macOS arm64 + Windows x64（CI 50594883569）与 Android arm64（CI 50594889913）。Windows 安装包解包后含 `$PLUGINSDIR/nsExec.dll`（1.0.10 没有），说明钩子已编入；设备程序含规则名。APK 证书 SHA-256 `757e8efa…cc5ff8b` 与 1.0.10 一致，versionCode 100001101。三平台更新包签名后推测试渠道 `updates/windows-beta/`，`verify-channel.mjs v1.0.11-beta.1` 通过，正式渠道仍为 1.0.10；安装包放 `clients/1.0.11-beta.1/`，公网下载校验一致。未切换 `clients/beta`、官网、标签和 GitHub Release；服务器设备程序未发布。均未真机验证。
- 2026-12-20：用户真机反馈：电脑之间直连，手机与电脑经中继；PC 上「检测连接」RT2 显示「两台设备不在同一网络」。查官方空间 Headscale 库的副本（只读）：手机公告 `223.72.120.184`（与 PC、Mini 同一出口）、`192.168.31.170`（与 PC `192.168.31.2`、Mini `192.168.31.3` 同网段）、`198.18.0.1`（代理软件虚拟网卡）及蜂窝地址。即确在同一局域网，判断有误：tsnet 状态里对端 `Addrs` 恒为空，单元测试的假客户端却给了对端地址，掩盖了问题。已按 3.3 修正。手机经中继的原因很可能是代理的 TUN 接管了局域网 UDP，待用户调整代理设置后确认。
- 2026-12-20（用户「发吧」）：1.0.11-beta.2（提交 9f7b8f4，含 3.3）同样三平台：GitHub 构建（CI 50610367683 macOS arm64 + Windows x64，50610374859 Android），APK 证书一致、versionCode 100001102，签名推测试渠道并 `verify-channel.mjs v1.0.11-beta.2` 通过，正式渠道仍 1.0.10；安装包放 `clients/1.0.11-beta.2/`，公网下载校验一致。均未真机验证。
