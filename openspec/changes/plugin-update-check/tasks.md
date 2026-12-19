## 1. 页面

- [x] 1.1 `web/accounts.test.mjs` 先写失败的断言：标签行的「检查更新」、打开插件中心自动检查、1 分钟内不重复、关闭后不访问
- [x] 1.2 `web/src/platform/catalog.ts` 记录上次检查时间并提供 `visit`；`market.tsx` 挂载时调用，按钮移到标签行；`style.css`。验收：`npm --prefix web run build`、`node web/accounts.test.mjs`、`npm run platform:test`、`npm --prefix web run lint`
- [x] 1.3 `docs/platform.md`。验收：`npm run spec:check`

- [x] 1.4 标题栏只提示连接异常：`web/src/main.tsx`，`web/accounts.test.mjs` 先写失败断言（已连接不显示、经服务器转发显示、连接中 8 秒后才显示），`docs/setup.md`。验收：`npm run platform:test`

## 2. 发布

- [x] 2.1 随 macOS arm64 1.0.10-beta.33 发布（用户 2026-12-19 授权，CI 50450317305）；Windows 未发
- [ ] 2.2 真机核对：插件中心自动检查、标题栏只在异常时显示——用户本人操作
