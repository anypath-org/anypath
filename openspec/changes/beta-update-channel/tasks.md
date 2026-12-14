## 1. 版本格式

- [ ] 1.1 新建 scripts/release-version.mjs 与 scripts/release-version.test.mjs，覆盖合法与非法版本、比较顺序、渠道判断和 versionCode；`node scripts/release-version.test.mjs` 通过。
- [ ] 1.2 修改 scripts/version.mjs，接受测试版号并写入 Android versionCode 与 macOS bundleVersion；`npm run version:sync` 后 `node scripts/version.mjs` 通过，非法版本报错。
- [ ] 1.3 修改 web/src-tauri/src/version.rs 的比较逻辑并补测试；`cargo test -p app version` 覆盖测试版低于同号正式版。

## 2. 客户端渠道

- [ ] 2.1 web/src-tauri/update-source 增加 `Beta` 来源与渠道化地址、清单校验，补 tests.rs；`cargo test -p anypath-update-source` 通过。
- [ ] 2.2 web/src-tauri/src/updates.rs 适配测试来源的保存与读取；`cargo check` 通过。
- [ ] 2.3 web/src/update-source.tsx 增加「测试版」选项和不降级提示，web/update-source.test.mjs 覆盖保存测试版；测试通过。
- [ ] 2.4 web/src/updates.tsx 非 Windows x64 只显示版本与手动升级说明，web/smoke.mjs 模拟 macOS 验证无按钮、无 `check_updates` 调用；`scripts/smoke.sh` 通过。
- [ ] 2.5 web/src/platform/sdk.ts 与 packages/sdk-js/compat.mjs 按 `X.Y.Z` 判断测试版兼容，web/compat.test.mjs 覆盖；测试通过。

## 3. 服务端推送

- [ ] 3.1 cmd/server/live.go、main.go 分渠道推送，live_test.go 覆盖测试订阅、正式清单拒绝测试版号、未配置测试清单；`go test ./... && go vet ./...` 通过。
- [ ] 3.2 compose.nginx.yaml、deploy/anypath.nginx.conf、../infrastructure/nginx/downloads.conf.example 增加测试目录、订阅和 `clients/beta` 路径；`nginx -t` 通过。

## 4. 发布流程

- [ ] 4.1 scripts/windows-release.mjs、windows-release.test.mjs、official-release.test.mjs 按渠道生成清单地址；测试通过。
- [ ] 4.2 scripts/windows-publish.sh 按渠道发布并语义比较，scripts/verify-channel.mjs 校验对应渠道；用临时目录模拟发布测试版和正式版，清单顺序符合规范。
- [ ] 4.3 scripts/client-release.mjs、client-release.test.mjs、check-client-packages.py 接受测试版文件名；测试通过。
- [ ] 4.4 .github/workflows/release.yml 对测试版创建预发布；`npm run workflow:test` 通过。
- [ ] 4.5 更新 docs/releasing.md、docs/platform.md 与 scripts/source-files.txt；`npm run review` 通过。

## 5. 官网与文档

- [ ] 5.1 ../website 读取可选 beta.json，测试版高于正式版时显示测试版下载区，test.mjs 覆盖有无测试版两种情况；网站测试通过。
- [ ] 5.2 ../docs 软件更新说明加入测试渠道与不降级说明。

## 6. 验收

- [ ] 6.1 用 `1.0.10-beta.1` 试打全平台包（CI 六目标与本机 Windows x64），核对文件名、内部版本、versionCode 和 CFBundleVersion，不发布。
- [ ] 6.2 运行 `npm run check`、`npm run platform:test`、`scripts/smoke.sh` 与 `npm run spec:check`。
- [ ] 6.3 发布正式版 1.0.9 到正式与测试渠道，部署服务端和 Nginx，验证两个订阅、两个清单、官网和 GitHub Release。
- [ ] 6.4 Windows x64 实机验证切换测试版、接收测试版和切回官方。
