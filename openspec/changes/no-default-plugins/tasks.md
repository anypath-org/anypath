## 1. 实现

- [x] 1.1 `web/src/platform/modules.ts`：无配置时返回空插件列表，旧版开关配置仍迁移内置包。先在 `web/platform.test.mjs` 写失败用例：首次打开本地空间侧栏无插件，插件中心可安装 PikPak。验收：`npm run platform:test`
- [x] 1.2 依赖首次自动安装的测试（`web/smoke.mjs`、`web/onboarding.test.mjs`、`web/platform.test.mjs`、`web/sync.test.mjs` 等）改为预置旧版开关配置。验收：`npm run platform:test`、`scripts/smoke.sh`

## 2. 文档

- [x] 2.1 `docs/platform.md` 说明插件需从插件中心安装。验收：`npm run spec:check`
