## 1. 导航与插件
- [x] 1.1 在 web/platform.test.mjs、web/smoke.mjs 和 SDK 测试覆盖分组、权限、操作与排序，确认旧版失败
- [x] 1.2 调整 modules.ts、page.tsx、main.tsx、shortcuts.tsx 和 sdk.ts，验证 Windows 模拟桥与普通 Web 隔离
- [x] 1.3 实现独立滚动、拖拽和键盘排序，验证窄屏、持久化及插件生命周期

## 2. 验证
- [x] 2.1 更新使用文档、SDK 示例说明与源码清单，运行规范、平台检查及冒烟测试
- [x] 2.2 构建 Windows 安装包并验证签名、隐私与升级兼容
- [ ] 2.3 Windows 实机确认拖动、快捷键注册及系统确认流程（当前 Linux 环境已通过交叉构建、Chromium 触屏和模拟原生桥测试，尚无 Windows 实机）

## 记录

- 2026-12-17：按用户要求加入长按拖动（`web/src/sidebar.tsx`）。触屏在图标任意位置长按 450 毫秒后提起，提起后阻止触摸滚动；8 像素内未动才算长按，快速滑动仍滚动；长按后松开不打开页面；屏蔽长按菜单。鼠标与手柄仍可直接拖动。先在 `web/platform.test.mjs` 用 Chromium 触屏模拟写断言并确认失败，再实现；另加鼠标按住不打开页面的断言。`npm run platform:test`、`scripts/smoke.sh`、`npm run review` 通过。未做真机触屏验证。
- 2026-12-17：按用户要求发布 macOS arm64 测试版 1.0.10-beta.25（含去掉侧栏插件组边框与分隔线、长按拖动排序）。CI 运行 49999841188（提交 d2e64ea）构建，包体摘要与 arm64 架构核对通过，更新包签名后推送测试渠道，`scripts/verify-channel.mjs` 通过；DMG 放入下载站 `clients/1.0.10-beta.25/`，线上摘要 f947ddd3…049b139e 一致；正式渠道仍为 1.0.9。仅 ad-hoc 签名，未公证，未做真机验证。Windows 与 Android 仍为 beta.22。
