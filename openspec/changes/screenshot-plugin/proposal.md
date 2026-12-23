## Why

用户希望在 Windows 和 macOS 上用同一个工具截图，能截超出一屏的长内容，并在截完后直接标注（2026-12-23）。系统自带工具在两个平台上操作不同，也不能对任意应用做长截图。

## What Changes

- 新增官方原生插件「截图」`org.anypath.business.screenshot`，带 Windows x64、macOS arm64 和 macOS x64 程序。
- 区域、窗口、全屏截图，支持多显示器和不同缩放比例。
- 长截图：用户自己滚动，程序连续截取选定区域并实时拼接，固定的顶栏和底栏只保留一份。
- 标注：矩形、椭圆、箭头、画笔、文字、马赛克，可改颜色和粗细，可撤销、重做。普通截图和长截图都能标注。
- 复制到剪贴板、保存为 PNG 或 JPEG。插件页设置保存目录和格式，查看最近保存的截图。
- 本体允许原生插件声明全局快捷键，按下后把动作交给它的本机程序。图标名单加入 `camera`。

## 不在本变更内

- 自动滚动、横向长截图。
- 钉在屏幕上、文字识别、录屏、发送到其他设备或上传。
- Linux、Android、浏览器和 Windows ARM64。
- 受系统或应用保护、禁止截取的内容。

## Capabilities

### New Capabilities

- `screenshot-plugin`：截图、长截图、标注、输出和录屏授权。
- `native-plugin-hotkeys`：原生插件声明全局快捷键并由本机程序接收动作。

### Modified Capabilities

（无。`plugin-hotkeys` 仍在未归档的 `pomodoro-plugin` 中，网页插件的行为不变。）

## Impact

- 主仓库：`web/src/platform/`（清单校验、快捷键、图标、安装确认）、`internal/plugins/verify.go`、SDK、`docs/platform.md`、`docs/releasing.md`、决策 0013 的补充。服务端不变，不涉及官方空间差异（0012）。
- plugins 仓库：新增 `screenshot/`（界面）和 `screenshot-service/`（Rust 程序），`native.mjs` 支持取用已构建的非 Go 程序，新增 macOS 构建任务。
- 发行：须先发支持新清单的客户端，再上架插件。macOS 正式上架依赖正在申请的 Apple Developer ID。
