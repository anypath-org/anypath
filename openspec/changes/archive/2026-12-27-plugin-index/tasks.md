## 1. 客户端和命令行

- [x] 1.1 `web/src/platform/sdk.ts`、`registry.ts`：简介条目的校验，签名包的下载和核对。先写测试 `packages/sdk-js/test.mjs`、`web/registry.test.mjs`。验收：测试通过
- [x] 1.2 `catalog.ts`、`market.tsx`：安装、更新、批量更新、自动更新和升级前检查先下载再继续。先写测试 `web/plugin-index.test.mjs`。验收：测试通过，`platform:test` 其余测试通过
- [x] 1.3 `cmd/agent/plugin.go`：安装和更新。先写测试 `plugin_test.go`。验收：`go test ./...`
- [x] 1.4 `docs/platform.md`、`docs/releasing.md`。验收：`pnpm run spec:check`

## 2. 网站

- [x] 2.1 website `build.mjs` 能生成新目录（开关暂时关闭），SDK 副本同步。验收：`test.mjs` 对两种格式都通过，新目录里没有代码
- [x] 2.2 `plugins.anypath.org/packages/` 允许跨域读取。验收：公网响应带 `Access-Control-Allow-Origin: *`

## 3. 发布和切换

- [x] 3.1 发布 1.0.11-beta.17：macOS arm64、Windows x64、Android。验收：公网文件核对一致
- [x] 3.2 用户的设备都更新后打开开关，发布新目录。验收：新客户端在真实目录上安装一个插件成功

2026-12-27：用户告知设备已更新，线上目录由 1,044,433 字节改为 16,781 字节，网站不再生成旧格式。公网 12 个签名包的大小和摘要与目录一致；浏览器中运行客户端界面，从公网目录安装并打开了「模型价格」和「汇率计算器」。原生插件未在真机上从新目录安装；命令行版只有 Go 测试覆盖。
