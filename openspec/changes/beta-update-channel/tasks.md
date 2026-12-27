## 1. 版本格式

- [x] 1.1 新建 scripts/release-version.mjs 与 scripts/release-version.test.mjs，覆盖合法与非法版本、比较顺序、渠道判断和 versionCode；`node scripts/release-version.test.mjs` 通过。
- [x] 1.2 修改 scripts/version.mjs，接受测试版号并写入 Android versionCode 与 macOS bundleVersion；`npm run version:sync` 后 `node scripts/version.mjs` 通过，非法版本报错。
- [x] 1.3 将版本比较移入 web/src-tauri/update-source/src/version.rs（app 依赖 GTK，无法在 Linux 与 CI 运行单测），web/src-tauri/src/version.rs 改为引用；`cargo test -p anypath-update-source` 覆盖测试版低于同号正式版。

## 2. 客户端渠道

- [x] 2.1 web/src-tauri/update-source 增加 `Beta` 来源与渠道化地址、清单校验，补 tests.rs；`cargo test -p anypath-update-source` 通过。
- [x] 2.2 web/src-tauri/src/updates.rs 适配测试来源的保存与读取；`cargo check --target x86_64-pc-windows-gnu -p app` 通过。
- [x] 2.3 web/src/update-source.tsx 增加「测试版」选项和不降级提示，web/update-source.test.mjs 覆盖保存测试版；测试通过。
- [x] 2.4 web/src/updates.tsx 非 Windows x64 只显示版本与手动升级说明，web/smoke.mjs 模拟 macOS 验证无按钮、无 `check_updates` 调用；`scripts/smoke.sh` 通过。
- [x] 2.5 web/src/platform/sdk.ts 与 packages/sdk-js/compat.mjs 按 `X.Y.Z` 判断测试版兼容，web/compat.test.mjs 覆盖；测试通过。

## 3. 服务端推送

- [x] 3.1 cmd/server/live.go、main.go 分渠道推送，live_test.go 覆盖测试订阅、正式清单拒绝测试版号、未配置测试清单；`go test ./... && go vet ./...` 通过。
- [x] 3.2 compose.nginx.yaml、deploy/anypath.nginx.conf、../infrastructure/nginx/downloads.conf.example 增加测试目录、订阅和 `clients/beta` 路径；`nginx -t` 通过。
  - 线上配置按同一改动更新并平滑重载，原有 7 个路径返回不变，新路径在发布前为 404。

## 4. 发布流程

- [x] 4.1 scripts/windows-release.mjs、windows-release.test.mjs、official-release.test.mjs 按渠道生成清单地址；测试通过。
- [x] 4.2 scripts/windows-publish.sh 按渠道发布并语义比较，scripts/verify-channel.mjs 校验对应渠道；用临时目录模拟发布测试版和正式版，清单顺序符合规范。
- [x] 4.3 scripts/client-release.mjs、client-release.test.mjs、check-client-packages.py 接受测试版文件名；测试通过。
- [x] 4.4 .github/workflows/release.yml 对测试版创建预发布并运行版本测试；YAML 解析通过，按正式与测试版号演练参数分别为无标志和 `--prerelease --latest=false`。
- [x] 4.5 更新 docs/releasing.md、docs/platform.md、docs/setup.md 与 scripts/source-files.txt；`npm run review` 通过。
- [x] 4.6 新建 scripts/deb-version.sh，测试版 DEB 控制版本改写为 `X.Y.Z~beta.N` 并由 scripts/package-client.sh 调用；本机用试打包 DEB 验证改写后 dpkg 判定 `1.0.9` 高于测试版、内容与权限不变、重复执行幂等。

## 5. 官网与文档

- [x] 5.1 ../website 读取可选 beta.json，测试版高于正式版时显示测试版下载区，test.mjs 覆盖有无测试版两种情况；网站测试通过。
- [x] 5.2 ../docs 软件更新说明加入测试渠道与不降级说明。

## 6. 验收

- [x] 6.1 用 `1.0.9-beta.1` 在临时分支试打全平台包（CI 六目标与本机 Windows x64），核对文件名、内部版本、versionCode 和 CFBundleVersion，不发布。
  - 结果：六个 CI 目标与本机 Windows x64 均构建成功，八包检查通过。NSIS 与主程序 ProductVersion 为 1.0.9-beta.1，APK versionCode 100000901，macOS CFBundleShortVersionString 1.0.9-beta.1、CFBundleVersion 1.0.9。DEB 首次为 1.0.9-beta.1，dpkg 判定其高于 1.0.9，经 4.6 修正后 CI 重跑得到 1.0.9~beta.1。临时分支已删除。
- [x] 6.2 运行 `npm run check`、`npm run platform:test`、`scripts/smoke.sh` 与 `npm run spec:check`。
- [x] 6.3 发布正式版 1.0.9 到正式与测试渠道，部署服务端和 Nginx，验证两个订阅、两个清单、官网和 GitHub Release。
  - 结果：服务端重建后正式订阅推 1.0.8、测试订阅无消息；发布后两个渠道的原有与新建连接均收到 1.0.9。verify-channel 与 client-release verify 通过，测试渠道安装包与正式包、固定下载地址逐字节相同。客户端校验代码分别接受两份线上清单并拒绝对方渠道的清单。clients/current 与 clients/beta 指向 1.0.9，官网无测试版下载区。GitHub Release 14 个附件，非预发布。
- [ ] 6.4 Windows x64 实机验证切换测试版、接收测试版和切回官方。
  - 受阻：当前环境为 Linux，无 Windows 实机。已验证交叉编译、模拟设置页与线上清单校验，尚未发布过真正的测试版。

## 7. 两个渠道各自发布（2026-12-27）

- [x] 7.1 scripts/publish-updates.sh、agent-release.sh 只发到版本所属渠道，scripts/beta-first.mjs 检查正式版之前有代码相同的测试版；`node scripts/publish-channel.test.mjs` 在临时目录实际运行两个发布脚本并通过。
- [x] 7.2 verify-channel.mjs、清单生成与各发行测试改为每个渠道只接受本渠道版本；测试通过。
- [x] 7.3 web/src/update-source.tsx、docs/releasing.md、docs/platform.md、0007 和使用文档改说明；`node web/update-source.test.mjs` 与 `pnpm run spec:check` 通过。
- [x] 7.4 为线上现有的 1.0.11 测试版补记构建提交；对线上目录运行检查，结果与各平台实际情况一致。
- [x] 7.5 2026-12-27 发布 1.0.11：发布前后测试渠道的清单与提交记录逐一比对，没有变化。
