## 1. 紧凑桌面
- [x] 1.1 修改 web/src 导航及样式，运行 web/smoke.mjs 验证图标、窄屏和快捷键。
- [x] 1.2 添加窗口操作和 web/src-tauri 主窗口权限，验证模拟调用、兼容性与签名构建。
- [ ] 1.3 Windows 实机验证拖动、最大化还原、最小化、关闭和边缘缩放。
  - 当前环境为 Linux，已验证模拟窗口调用、交叉构建、签名和公网更新，缺少 Windows 实机。
- [x] 1.4 在 web/src 调整设置和退出位置，通过 web/smoke.mjs 验证桌面齿轮、手机设置和退出登录。
- [x] 1.5 在 web/src-tauri 添加 tauri.macos.conf.json 与 macOS 拖动权限，修改 web/src/frame.tsx、main.tsx 和 style.css 将系统按钮放入侧栏，通过 web/smoke.mjs 模拟 macOS 验证拖动区域与无自绘按钮。
- [ ] 1.6 macOS 实机验证系统按钮位置、拖动、全屏和窄窗口抽屉。
  - 当前环境为 Linux，已在浏览器模拟 macOS 主窗口验证类名、拖动区域、标志位置和无自绘按钮，缺少 Mac 实机与 macOS 构建。
