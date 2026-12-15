## 1. 实现

- [x] 1.1 `web/accounts.test.mjs`：官方空间首次打开插件中心即请求官方市场并列出可更新插件；“恢复内置市场”后重载不再请求。先写失败用例
- [x] 1.2 `web/src/platform/catalog.ts`、`web/src/main.tsx`：`registry` 未设置时官方空间取官方市场，空字符串表示用户已关闭
- [x] 1.3 本地空间仍不请求注册表：`web/platform.test.mjs` 或现有用例覆盖
- [x] 1.4 `docs/platform.md` 用户操作一节与 `../docs/guide.html` 已改。隐私政策第 1 节“IP 地址、请求时间、客户端版本”一行已覆盖读取公开目录的访问日志，请求不带 Cookie、空间地址和已安装清单，未改协议文本
- [x] 1.5 验收：`npm run check`、`npm run platform:test`

## 2. 发布

- [x] 2.1 2026-12-15 发布 Windows x64 1.0.10-beta.10 到测试渠道（`verify-channel.mjs` 校验通过），文档站已更新。其他平台随下次整版发布
