## 1. 客户端

- [x] 1.1 `web/src-tauri/vault`：加密保存、同步密钥、密封、备份及测试；CI 一并运行
- [x] 1.2 `web/src-tauri/src/vault.rs`：各平台设备密钥与命令；Android Keystore（`InstallerPlugin.kt`）
- [x] 1.3 权限 `secret`：`sdk.ts`、`internal/plugins/verify.go`、SDK 类型与测试
- [x] 1.4 `anypath.secret`、同步密钥与备份窗口、设置页、卸载和退出登录提示、英文
- [x] 1.5 识别二维码支持粘贴和相机
- [x] 1.6 `web/plugin-secret.test.mjs`：两台设备共用密钥、第二个插件不再询问、更换密钥、备份、卸载
- [x] 1.7 `docs/platform.md`

## 2. 云资源

- [x] 2.1 去掉自带的密钥与加密，改由页面请客户端加密；旧格式用本机配置重新上传；更新测试、英文和规范

## 3. 验收

- [x] 3.1 全部自动测试；macOS arm64、Windows x64 测试版发布。结果（2026-12-28）：1.0.13-beta.1 进测试渠道，公网核对一致
- [x] 3.2 Windows 凭据管理器、macOS 钥匙串在构建机上验证（CI 的 `vault` 任务）。结果（2026-12-28）：在 GitHub 的 Windows、macOS 上写入、读回和删除均通过
- [ ] 3.3 用户真机验收（含 Android）
