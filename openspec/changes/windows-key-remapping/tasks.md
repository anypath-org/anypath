# Tasks
## 1. Windows 快捷键
- [x] 1.1 在 web/src-tauri/src 测试并实现组合校验、冲突回滚、原生注册及发送、本地保存。运行 Rust 测试并交叉构建。
- [x] 1.2 在 web/src 设置页增加映射管理，测试仅 Windows 可见、多组编辑、错误提示及窄屏布局，执行 Web 构建与冒烟测试。
- [x] 1.3 更新 README 和部署，验证安装包签名、权限及公网升级。
- [ ] 1.4 Windows 真机验证后台截图、占用冲突、重启恢复和退出释放。

## 2. 录入按键与更多按键
- [x] 2.1 在 web/src-tauri/src/shortcut_rules.rs 增加按键和单独使用的规则，先写用例。验收：rustc --test 通过。
- [x] 2.2 在 web/src-tauri/src/shortcuts.rs 发送扩展键，录入期间把已启用的组合交给页面。验收：Windows x64 目标编译通过。
- [x] 2.3 在 web/src/shortcuts.tsx 增加录入与手动选择，同步英文。验收：web/platform.test.mjs 覆盖录入、取消、系统占用、已启用映射和不可用按键。
- [x] 2.5 去掉保存按钮和系统确认框，更改立即生效；失败时保留原映射，编辑窗口不关闭。验收：web/platform.test.mjs、Windows x64 目标编译通过。
- [ ] 2.4 Windows 真机验证：录入 PrintScreen 与 Win 组合、录入已启用的组合不触发目标、F8 单独触发、方向键与 Home 作为目标。

## 验收记录
0.1.4 已发布。5 项 Rust 规则测试、模拟原生接口的浏览器冒烟测试、Web 构建和 npm run check 通过。验证 Windows x64 交叉编译、权限范围、安装包更新签名、下载字节及从 0.1.3 到 0.1.4 的公网通知。1.4 待 Windows 真机验收，本机构建环境为 Linux。
