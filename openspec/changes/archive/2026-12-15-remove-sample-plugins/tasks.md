## 1. 测试先行

- [x] 1.1 `packages/sdk-js/test.mjs`：基础清单改用 records 视图，新增 note、counter、calculator 被拒绝的用例。验收：`node --experimental-strip-types packages/sdk-js/test.mjs` 先失败
- [x] 1.2 `web/platform.test.mjs`：随手记流程改用导入的脚本插件「备忘」，计步改用脚本插件，断言市场不再出现三个演示插件，旧随手记配置进入隔离区。`web/script.test.mjs` 内联 WASM 样本，`web/compat.test.mjs` 改用保留视图。验收：`npm run platform:test`。纯 Web 本地模式不显示需要远程空间的设备概况，故不用它替代

## 2. 实现

- [x] 2.1 `web/src/platform/sdk.ts`、`runtime.tsx`、`modules.ts`：删除 note、counter、calculator 视图及图标，保留脚本视图的 `calculatorBytes`。验收：1.1、1.2 通过
- [x] 2.2 `web/src/platform/catalog.json`、`examples/plugins/{notes,counter,multiply}.json`、`scripts/source-files.txt`：删除三个演示插件。验收：`npm run check`

## 3. 文档

- [x] 3.1 `README.md`、`README.zh-CN.md` 删除随手记上手步骤，`docs/platform.md` 删除三种视图说明并更新打包示例。验收：`npm run spec:check`

## 4. 线上市场

- [x] 4.1 plugins、registry、website 仓库下架三个插件并重新部署 plugins.anypath.org。2026-12-15 已上线，市场目录 8 项
