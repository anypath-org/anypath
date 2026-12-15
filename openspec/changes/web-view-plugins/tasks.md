## 1. 隔离前提

- [x] 1.1 `web/src/platform/web/probe.ts` 与内置探测页：检查原生通道是否可见并尝试调用。测试：`web/webview.test.mjs` 在浏览器模拟可调用与不可调用两种情况。验收：探测失败时不加载插件
- [x] 1.2 Linux 本机用 xvfb 运行调试版客户端（WebKitGTK 2.54.3），装入探测用网页插件。2026-12-15 结果：产品内探测通过并加载了插件；框架内无 `__TAURI_INTERNALS__`，读不到父页面和存储，`ipc://` 请求失败，`eval` 被拦截；HTTPS 请求成功，HTTP 被拦截；存储往返正常。详见 0010「Linux 实测」
- [ ] 1.3 真机探测：Windows、macOS、Android 各一次，记录每条途径的结果。任一平台未通过则在该平台停用网页视图并另行处理。待用户实测

## 2. 宿主

- [x] 2.1 `web/src/platform/sdk.ts`：`view: "web"` 的清单类型与校验（512 KiB、拒绝外部脚本、权限仅限通道能力），`packages/sdk-js/test.mjs` 先写失败用例
- [x] 2.2 `web/src/platform/web/document.ts` 与 `panel.tsx`：解析文档、计算脚本摘要、写入内容安全策略、沙箱 iframe、外框名称。测试：远程脚本、动态插入脚本、`eval` 均不执行；读取父页面失败
- [x] 2.3 `web/src/platform/web/bridge.ts` 与 `panel.tsx`：`MessagePort` 通道、存储、剪贴板、选文件、扫码、外观。测试：未声明能力被拒绝，存储往返，卸载清除
- [x] 2.4 包体存储改用 IndexedDB，含回滚包；IndexedDB 不可用时拒绝安装。测试：安装、升级、回滚、卸载
- [x] 2.5 `market.tsx` 安装确认框的固定说明；`runtime.tsx`、`modules.ts` 接入侧栏与快捷导航
- [x] 2.6 验收：`npm run check`、`npm run platform:test`、`scripts/smoke.sh`

## 3. SDK 与文档

- [x] 3.1 `packages/sdk-js/build.mjs` 支持网页视图目录打包（`web/src/platform/web/bundle.ts`），类型定义 `anypath-web.d.ts`，`examples/web-tool` 示例。通道脚本由宿主注入，不另发 `anypath-web.js`
- [x] 3.2 `docs/platform.md` 开发插件章节，`docs/decisions/0010` 随实测结果更新

## 4. 汇率计算器

- [x] 4.1 汇率来源：用户确认采用自建静态数据。上游 fawazahmed0 currency-api（CC0 1.0，每日更新，jsDelivr 主源、Cloudflare Pages 备源）
- [x] 4.2 `../infrastructure/rates/`：`update.py` 校验后原子替换 `/var/www/anypath-org/data/rates.json`，systemd 定时器每 6 小时运行；Nginx 开放 `https://anypath.org/data/rates.json` 并允许任意来源。2026-12-15 已部署，线上返回 200 与跨域头，`LIVE=1` 浏览器测试在宿主内读到线上汇率
- [x] 4.3 `../plugins/currency/`：换算、切换基准、搜索添加、移除、缓存、刷新。`node test.mjs` 覆盖换算、金额解析、格式、搜索、状态恢复
- [x] 4.4 `../plugins/currency/browser.test.mjs`（主仓库根目录运行，模拟汇率接口）：输入金额、切换基准、搜索添加、移除、重新打开、断网。用临时密钥和测试标识签名，官方签名包未生成
- [x] 4.5 2026-12-15 用官方密钥签名 1.0.0，收入 `../registry/history` 并部署市场（`registry-v1.json` 与市场页）；客户端内置市场 `catalog.json` 同步收录。不进 v2 目录：旧客户端不识别网页视图

## 5. 发布与验收

- [ ] 5.1 提高版本号，发布客户端。2026-12-15 已发布 Windows x64 1.0.10-beta.8 到测试渠道（清单、签名、摘要经 `verify-channel.mjs` 校验）。同日又发布 Windows x64 1.0.10-beta.9（网页插件铺满内容区、跟随客户端配色）与汇率计算器 1.0.1（卡片式界面）。macOS、Linux、Android、Windows ARM64 未发布，故未勾选
- [ ] 5.2 真机：各平台安装汇率计算器，换算、添加币种、断网使用正常。待用户实测
