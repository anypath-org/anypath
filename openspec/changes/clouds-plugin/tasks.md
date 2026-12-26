## 1. 本体：原生插件同步数据（主仓库）

- [x] 1.1 清单校验允许原生插件声明 `sync`：先改 `packages/sdk-js/test.mjs`、`internal/plugins/notice_test.go`、`web/plugin-background.test.mjs`，再改 `web/src/platform/sdk.ts`、`internal/plugins/verify.go`。验收：测试通过
- [x] 1.2 决策 0013 补充、`docs/platform.md`。验收：`pnpm run spec:check`

## 2. 程序（plugins 仓库 `clouds-service/`）

- [x] 2.1 账号保存与加密、金额、代理。验收：`go test ./...`
- [x] 2.2 阿里云：V3 签名（官方示例）、ECS、轻量、余额、账单。验收：同上；用无效密钥请求真实接口，地址和报错识别正确
- [x] 2.3 谷歌云：服务账号、虚拟机、账单导出。验收：同上
- [x] 2.4 定时读取、缓存、部分失败、提醒。验收：同上
- [x] 2.5 配置同步：密钥、加密、合并、旧数据和错误密钥。验收：同上
- [x] 2.6 许可清单拒绝 GPL/LGPL。验收：`node licenses.mjs --check`

## 3. 界面与构建（plugins 仓库 `clouds/`）

- [x] 3.1 总览、服务器、费用、设置和同步。验收：`local.test.mjs`（真实程序、模拟的云、两台电脑）通过，宽窄与深浅色截图核对
- [x] 3.2 构建五个目标，README，CI 在 Windows、macOS 上运行程序测试。验收：工作流通过

## 4. 发行与真机验收

- [x] 4.1 发布客户端 1.0.11-beta.14（macOS arm64、Windows x64），再上架插件 1.0.0。验收：公网下载内容与签名清单逐字节一致。结果（2026-12-26）：客户端 1.0.11-beta.14 进测试渠道，插件 1.0.0 带五个目标上架，程序测试在 GitHub 的 Windows、macOS、Linux 上通过
- [x] 4.3 图标与网盘重复：图标名单加入 `server`（`packages/sdk-js/test.mjs`、`sdk.ts`、`modules.ts`），云资源改用它，插件仓库的 `check.mjs` 拒绝重复图标。验收：客户端 1.0.11-beta.15 进测试渠道，插件 1.0.1 上架。结果（2026-12-26）：两者均已发布，公网内容核对一致
- [x] 4.4 添加账号的表单（`clouds/settings.js`、`style.css`）：创建密钥的步骤单独一页，必填项不用滚动，来回切换不丢已填内容。验收：`local.test.mjs` 通过，宽窄与深浅色截图核对，插件 1.0.2 上架。结果（2026-12-26）：已上架，公网内容核对一致
- [x] 4.5 图表刻度（`clouds/main.js` 的 `columns`）：只写数字，按文字长度留位置，大金额和长货币名不超出卡片。验收：`local.test.mjs` 用 SGD 0.01 到 1200 万核对，插件 1.0.3 上架。结果（2026-12-26）：已上架，公网内容核对一致
- [ ] 4.2 真机：真实阿里云、谷歌云账号的服务器、费用与控制台一致，提醒，两台电脑同步。——用户本人操作

## 5. 服务器负载（1.1.0）

- [x] 5.1 程序读取两家的监控（`clouds-service/load.go`、`load_test.go`、`fakecloud`）：时间范围、单位换算、没有监控程序、缺少权限、短时间不重复读。验收：`go test ./...`；用无效密钥请求真实接口，地址和动作名识别正确
- [x] 5.2 界面（`clouds/main.js`、`style.css`）：曲线、同步查看某一刻、磁盘空间、安装说明；策略和创建步骤加入监控权限。验收：`local.test.mjs` 通过，宽窄与深浅色截图核对
- [x] 5.3 程序测试在 GitHub 的 Windows、macOS、Linux 上通过，插件 1.1.0 上架，公网内容核对一致。结果（2026-12-27）：均已完成
- [x] 5.5 磁盘空间显示已用和总容量，服务器详情由弹窗改为整页（`load.go`、`main.js`、`index.html`）。验收：`go test ./...`（三个系统）和 `local.test.mjs` 通过，插件 1.2.0 上架。结果（2026-12-27）：已上架，公网内容核对一致
- [ ] 5.4 真机：真实账号的负载与控制台一致。——用户本人操作
