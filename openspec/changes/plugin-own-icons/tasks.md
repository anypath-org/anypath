## 1. 客户端

- [x] 1.1 清单校验接受路径数据：先在 `packages/sdk-js/test.mjs` 写测试，再改 `web/src/platform/sdk.ts`。验收：测试通过，含引号、尖括号、地址和超长的内容被拒绝
- [x] 1.2 显示自带图标（`web/src/platform/modules.ts`）。验收：`web/webview.test.mjs` 核对侧栏里的图形和样式，截图核对
- [x] 1.3 `docs/platform.md`。验收：`pnpm run spec:check`

## 2. 市场网站和 SDK 副本

- [x] 2.1 `website/build.mjs` 显示自带图标，三个仓库的 SDK 副本同步。验收：各仓库的检查和 `website/test.mjs` 通过

## 3. 发行

- [x] 3.1 发布客户端 1.0.11-beta.16（macOS arm64、Windows x64）。验收：签名与公网内容核对一致。结果（2026-12-26）：已进测试渠道
