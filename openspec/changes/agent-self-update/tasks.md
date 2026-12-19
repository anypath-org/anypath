## 1. 设备程序

- [x] 1.1 先在 `cmd/agent/selfupdate_test.go` 写测试（minisign 校验：有效签名、篡改内容、错误公钥、绑定版本不符；内置公钥与 `tauri.windows.conf.json` 一致；渠道选择；只升不降；系统目录、AppImage、不可写目录拒绝；`update` 下载校验替换、摘要不符不替换；`update auto on|off`；自动检查关闭时不请求、开启时更新并请求重启），确认失败
- [x] 1.2 实现 `cmd/agent/selfupdate.go`，在 `cmd/agent/device.go` 加 `version`、`update` 子命令和 `run` 中的检查与原地重启。验收：1.1 通过，`go test ./...`、`go vet ./...`，用现有已签名发布包核对 Go 校验与 Tauri 签名互通

## 2. 发布

- [x] 2.1 先写 `scripts/agent-release.test.mjs`（清单内容、渠道目录、程序文件名、签名版本校验），确认失败；实现 `scripts/agent-release.mjs` 与 `scripts/agent-release.sh`，接入 `npm run check`。验收：测试通过
- [x] 2.2 更新 `docs/releasing.md`、`docs/platform.md`、`deploy/anypath-agent.service`。验收：`npm run check`、`npm run spec:check`

## 3. 验收

- [x] 3.1 本地用临时密钥与本地目录演练发布脚本，并让 `anypath-agent update` 从本地渠道更新
- [x] 3.2 发布设备程序到更新渠道，`anypath-share` 换上发布版并开启自动更新

## 记录

- 2026-12-19：设备程序测试先因 `agentRelease` 等未定义编译失败，实现后通过；首轮发现 `plugins.Compare` 不认 `-beta.N`，改按 `scripts/release-version.mjs` 规则比较。发布脚本测试先因模块不存在失败。用 beta.33 的真实 Tauri 签名包核对 Go 校验（`ANYPATH_SIGNED_PACKAGE=… go test -run TestTauriSignature`，可信注释含 `version:1.0.10-beta.33`）通过。`go test ./...`、`go vet ./...`、`npm run check`、`npm run spec:check` 通过。
- 3.1：用真实更新密钥在临时目录与本地 HTTP 服务演练 `agent-release.sh` 全流程（构建、签名、发布、读回核对）；标为 beta.32、指向本地渠道的程序 `update` 后与发布产物逐字节一致、权限 755、无残留。演练产物已删除。`bin/agent` 是旧的本地构建文件，产物目录因此改为 `bin/agent-releases/`。
- 3.2：从提交 bddc9c7 构建并发布设备程序 1.0.10-beta.33（x64、arm64）到测试渠道和下载站 `clients/1.0.10-beta.33/`。首次读回 404：releases 站点按文件名放行，已备份 `/etc/nginx/anypath-org.conf.bak-20261219-210145-agent` 后加入设备程序规则，`nginx -t` 通过并重载，同步到 infrastructure 仓库（169563f）；之后读回核对通过，桌面原有清单与签名仍可访问。`anypath-share` 换上标为 beta.32 的程序并开启 `update auto on`，重启服务后 1 分钟日志显示「设备程序已从 1.0.10-beta.32 更新到 1.0.10-beta.33，正在重启」，进程号 60818 不变，重新连接账号与组网，文件插件重新运行，程序与发布文件逐字节一致。同一时刻插件自动检查被重启取消并误记为错误，已修复（停止时不记日志）并加回归测试；该修复在下一版设备程序中发布。
