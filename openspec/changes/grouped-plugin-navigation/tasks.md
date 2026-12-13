## 1. 导航与插件
- [x] 1.1 在 web/platform.test.mjs、web/smoke.mjs 和 SDK 测试覆盖分组、权限、操作与排序，确认旧版失败
- [x] 1.2 调整 modules.ts、page.tsx、main.tsx、shortcuts.tsx 和 sdk.ts，验证 Windows 模拟桥与普通 Web 隔离
- [x] 1.3 实现独立滚动、拖拽和键盘排序，验证窄屏、持久化及插件生命周期

## 2. 验证
- [x] 2.1 更新使用文档、SDK 示例说明与源码清单，运行规范、平台检查及冒烟测试
- [x] 2.2 构建 Windows 安装包并验证签名、隐私与升级兼容
- [ ] 2.3 Windows 实机确认拖动、快捷键注册及系统确认流程（当前 Linux 环境已通过交叉构建、Chromium 触屏和模拟原生桥测试，尚无 Windows 实机）
