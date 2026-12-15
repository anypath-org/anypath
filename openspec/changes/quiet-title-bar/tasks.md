## 1. 实现

- [x] 1.1 `web/accounts.test.mjs`、`web/onboarding.test.mjs`：标题栏无切换空间与外观按钮；设置页切换空间；快速前往切换外观。先写失败用例
- [x] 1.2 `web/src/main.tsx`：移除标题栏两个按钮，设置页增加“空间”栏目，快速前往传入命令
- [x] 1.3 `web/src/navigation.tsx`：`Palette` 支持命令项
- [x] 1.4 其余测试改从侧栏进入设置页
- [x] 1.5 验收：`npm run check`、`npm run platform:test`

## 2. 发布

- [x] 2.1 2026-12-15 发布 Windows x64 1.0.10-beta.11 到测试渠道（`verify-channel.mjs` 校验通过，安装包公开摘要 661f0e59…8093a 与本地一致），文档站已更新。其他平台随下次整版发布
