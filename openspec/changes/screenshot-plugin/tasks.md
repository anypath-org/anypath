## 1. 验证（plugins 仓库 `screenshot-service/`，结论写回 design.md）

- [x] 1.1 拼接模块 `src/stitch.rs`：先写测试，用合成画面覆盖连续滚动、固定顶栏和底栏、过快、往回滚、重复纹理、纯色和高度上限。验收：`cargo test`，结果与原始长图逐像素一致，无法判断时不拼接
- [x] 1.2 最小程序：按宿主协议启动，经 `/local/` 触发，在各显示器显示选区层，截图写入文件，并能连续截取和拼接。验收：Windows x64 交叉编译、macOS 双架构构建成功
- [ ] 1.3 Windows 真机：经 AnyPath 启动时窗口可见、Esc 有效、不同缩放比例的多屏坐标正确、边框不入图、滚动穿透。——用户本人操作
- [ ] 1.4 macOS 真机：同上，另记录录屏授权归属、授权后是否需重启、程序和客户端更新后授权是否保留、中文输入法。——用户本人操作
- [x] 1.5 按结果定下依赖、拼接阈值和授权方案，更新 design.md；依赖许可检查拒绝 GPL/LGPL。授权方案若改变本体边界，先请用户确认

## 2. 本体：原生插件快捷键（主仓库）

- [x] 2.1 清单校验：先在 `packages/sdk-js/test.mjs`、`internal/plugins/verify_test.go` 写合法、不一致和网页插件缺 `background` 的测试，再改 `web/src/platform/sdk.ts`、`internal/plugins/verify.go`、`packages/sdk-js/`。验收：`pnpm run platform:test`、`go test ./...`、`go vet ./...`
- [x] 2.2 注册与转交：先写测试，再改 `web/src/platform/hotkeys.ts` 及其使用处，动作发到 `/local/hotkey`，未就绪时提示且不补发。验收：隐藏窗口、改键、冲突、停用、切换空间的测试通过，番茄钟的快捷键测试不受影响
- [x] 2.3 安装确认与插件详情列出原生插件的按键；图标名单加入 `camera`（`sdk.ts`、`modules.ts`），同步各仓库的 SDK 副本。验收：`pnpm --dir web run build`、电脑与手机宽度截图核对
- [x] 2.4 文档：`docs/platform.md`、`docs/decisions/0013-plugin-background.md` 补充原生插件快捷键。验收：`pnpm run spec:check`

## 3. 截图程序（plugins 仓库 `screenshot-service/`）

- [x] 3.1 选区：区域、窗口吸附、全屏、调整、取消、重复触发、多屏缩放。坐标换算先写测试。验收：`cargo test`、`cargo clippy -- -D warnings`
- [x] 3.2 标注：`src/annotate.rs` 的对象、命中、撤销重做、导出，先写测试，含马赛克区域原像素不残留和长图坐标；再做工具条与文字输入。验收：`cargo test`，导出图像与基准一致
- [x] 3.3 长截图：选区外工具条、实时预览、对不上时提示、完成后进入编辑窗口。验收：以录制的画面序列测试完整流程
- [x] 3.4 复制与保存：文件命名、同名不覆盖、目录失效与磁盘写入失败后保留编辑状态，先写测试。验收：`cargo test`
- [x] 3.5 本机接口与 macOS 授权检查：`/local/hotkey`、设置、最近的截图、授权状态；校验 `ANYPATH_TOKEN`。用假系统测试。验收：未授权时不进入选区

## 4. 界面与构建（plugins 仓库 `screenshot/`、`native.mjs`）

- [x] 4.1 插件页：截图按钮、保存目录与格式、最近的截图、授权说明。先写 `local.test.mjs`（隔离框架 + 假系统程序）。验收：测试通过，电脑与窄窗口截图核对
- [x] 4.2 构建：`native.mjs` 支持取用已构建的 Rust 程序；新增 macOS 双架构构建任务；Windows 程序无控制台窗口。验收：`build.mjs manifest` 通过，「文件」「网盘」「代理启动」的构建不受影响
- [x] 4.3 plugins 的 README 与主仓库 `docs/releasing.md`（Rust 程序构建、Developer ID 签名与公证）。验收：plugins `check.mjs`

## 5. 发行与真机验收

- [ ] 5.1 客户端与 macOS 程序改用 Developer ID 签名并公证。受阻：Apple Developer ID 申请中。验收：`codesign --verify --strict`、客户端另用 `spctl` 与 `stapler` 核对，插件裸程序不能附公证票据，核对公证记录，更新一次后录屏授权仍有效
- [x] 5.2 先发含第 2 组改动的客户端测试版（macOS arm64、Windows x64），再签名并上架插件 1.0.0。验收：公网下载内容与签名清单逐字节一致。结果（2026-12-23）：macOS arm64 与 Windows x64 客户端 1.0.11-beta.5 已进测试渠道；插件 1.0.0 已上架，按 5.1 先只带 Windows x64
- [x] 5.5 按用户要求在证书下来前先上架 macOS arm64 试用版（插件 1.0.1，临时签名，Windows 程序不变）。验收：公网下载内容与签名清单一致。结果（2026-12-24）：已上架，录屏授权与更新后是否保留由 1.4、5.4 核对
- [x] 5.6 按用户要求去掉插件页的延时截图（「3 秒后开始」），点按钮立即开始。验收：`local.test.mjs` 通过。结果（2026-12-24）：插件 1.0.2 已上架，程序文件与 1.0.1 相同
- [x] 5.7 在插件页里改快捷键：宿主接口 `hotkeys.list`、`hotkeys.edit`（`web/src/platform/web/bridge.ts`、`panel.tsx`、`hotkey-settings.tsx`），类型与文档，截图页的「快捷键」一节。验收：`web/plugin-background.test.mjs`、`screenshot/local.test.mjs` 通过；先发客户端 1.0.11-beta.10，再上架插件 1.0.3。结果（2026-12-24）：客户端 macOS arm64 与 Windows x64 已进测试渠道，插件已上架，程序文件与 1.0.2 相同；公网内容核对一致，真机改键由 5.3、5.4 核对
- [x] 5.8 默认工具：`screenshot-service/src/editor.rs`、`store.rs`、`http.rs`，插件页「标注」一节。验收：`cargo test`、`screenshot/local.test.mjs` 和真实 Windows、macOS 虚拟机上的截图测试通过，上架插件 1.2.0 且公网内容核对一致。结果（2026-12-29）：已上架，两个系统的虚拟机测试通过，公网核对一致；真机由 5.3、5.4 核对
- [x] 5.9 默认颜色和粗细：`screenshot-service/src/editor.rs`、`store.rs`、`http.rs`、`app.rs`，插件页「标注」一节；连着改几项设置时逐个保存。验收：`cargo test`、`screenshot/local.test.mjs` 和真实 Windows、macOS 虚拟机上的截图测试通过，上架插件 1.3.0 且公网内容核对一致。结果（2026-12-29）：已上架，两个系统的虚拟机测试通过，公网核对一致；真机由 5.3、5.4 核对
- [x] 5.10 马赛克与原内容无关（`screenshot-service/src/annotate.rs`），马赛克和长截图换图标（`paint.rs`）。验收：`cargo test` 核对不同内容打码后输出相同，真实 Windows、macOS 虚拟机上的截图测试通过，上架插件 1.4.0 且公网内容核对一致。结果（2026-12-29）：已上架，两个系统的虚拟机测试通过，公网核对一致；真机由 5.3、5.4 核对
- [x] 5.11 证书下来前客户端改用自签名证书：`scripts/sign-macos.sh`、`package-client.sh`、`packages.yml`。验收：`scripts/sign-macos.test.sh` 在 macOS 15、26、27 虚拟机上通过（更新后授权保留，临时签名的对照组失效），客户端 1.0.13-beta.4 macOS arm64 进测试渠道。结果（2026-12-31）：三个系统通过（运行 52907551153），beta.4（运行 52907552714）已进测试渠道，公网核对一致；真机由 5.4 核对
- [x] 5.12 去掉改键弹窗，在插件页的行内改键：宿主接口 `hotkeys.record`、`disable`、`reset` 取代 `edit`（`web/src/platform/hotkeys.ts`、`hotkey-settings.tsx`、`web/bridge.ts`、`web/panel.tsx`），类型与文档；截图、菜单栏、启动器共用 `hotkeys.js`。验收：`web/plugin-background.test.mjs` 和三个插件的 `local.test.mjs` 通过，旧 WebKit 核对焦点；先发客户端 1.0.13-beta.6，再上架三个插件，公网内容核对一致。结果（2026-12-31）：客户端 1.0.13-beta.6（运行 52919833567）macOS arm64 与 Windows x64 已进测试渠道，截图 1.5.0、菜单栏 1.1.0、启动器 1.1.0 已上架，程序文件不变，公网核对一致；焦点在 WebKit 18.2、26.0 上核对；真机由 5.3、5.4 核对
- [x] 5.13 没选区域时 Esc 也能退出：`screenshot-service/src/app.rs`、`sys/`。验收：`screenshot/system.test.mjs` 先在旧程序上失败，再在真实 Windows、macOS 虚拟机上通过，上架插件 1.5.1 且公网内容核对一致。结果（2026-12-31）：旧程序在两个系统上都失败（运行 52974407239），新程序都通过（运行 52976075705），已上架，公网核对一致；真机由 5.3、5.4 核对
- [ ] 5.3 Windows 真机：按规范场景逐项核对，长截图至少覆盖 Chrome、微信、PDF 阅读器和 VS Code。——用户本人操作
- [ ] 5.4 macOS 真机：同上，另核对首次授权、收回授权和更新后授权。——用户本人操作
