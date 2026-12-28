## Why

用户希望在电脑和手机上用同一份两步验证码，配置加密后同步（2026-12-28）。

## What Changes

- 新增网页插件「两步验证器」`org.anypath.business.authenticator`，Windows、macOS、Linux 和 Android 都能用。
- 添加：识别二维码、粘贴 `otpauth://` 链接、手动输入密钥；导入 Google 身份验证器导出的二维码。
- 显示验证码和倒计时，点一下复制；搜索、排序、修改、删除。
- 内容用 `anypath.secret` 加密保存，断网可用；可选同步；可导出加密备份。

不做：浏览器版、自动填写、打开时验证指纹（以后再考虑）、Steam 等非标准算法。

## Impact

- 依赖 `sync-key`，需要客户端 1.0.13-beta.1 起。
