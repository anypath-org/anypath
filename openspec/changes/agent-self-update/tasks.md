## 1. 设备程序

- [x] 1.1 先在 `cmd/agent/selfupdate_test.go` 写测试（minisign 校验：有效签名、篡改内容、错误公钥、绑定版本不符；内置公钥与 `tauri.windows.conf.json` 一致；渠道选择；只升不降；系统目录、AppImage、不可写目录拒绝；`update` 下载校验替换、摘要不符不替换；`update auto on|off`；自动检查关闭时不请求、开启时更新并请求重启），确认失败
- [x] 1.2 实现 `cmd/agent/selfupdate.go`，在 `cmd/agent/device.go` 加 `version`、`update` 子命令和 `run` 中的检查与原地重启。验收：1.1 通过，`go test ./...`、`go vet ./...`，用现有已签名发布包核对 Go 校验与 Tauri 签名互通

## 2. 发布

- [x] 2.1 先写 `scripts/agent-release.test.mjs`（清单内容、渠道目录、程序文件名、签名版本校验），确认失败；实现 `scripts/agent-release.mjs` 与 `scripts/agent-release.sh`，接入 `npm run check`。验收：测试通过
- [x] 2.2 更新 `docs/releasing.md`、`docs/platform.md`、`deploy/anypath-agent.service`。验收：`npm run check`、`npm run spec:check`

## 3. 验收

- [ ] 3.1 本地用临时密钥与本地目录演练发布脚本，并让 `anypath-agent update` 从本地渠道更新
- [ ] 3.2 发布设备程序到更新渠道，`anypath-share` 换上发布版并开启自动更新
