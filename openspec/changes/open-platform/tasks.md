## 1. 核心
- [x] 1.1 web/src 注册表控制导航、概览、命令与配置，页面测试校验禁用和持久化。
## 2. 工作空间
- [x] 2.1 web/src 与 web/src-tauri 本地启动、HTTPS 切换，浏览器模拟断网测试。
- [x] 2.2 cmd/agent 与 Windows 安装包集成，验证模拟下载、退出清理和打包内容。
- [x] 2.3 cmd/server 支持 SQLite 及独立工作空间，运行 Go 测试和冒烟。
## 3. 官方插件
- [x] 3.1 web/src 模块管理、官方业务拆分和启停，浏览器验收。
## 4. SDK
- [x] 4.1 SDK v1、权限隔离、签名、升级、回滚、撤销与卸载，运行篡改与失败测试。
## 5. 市场
- [x] 5.1 市场、外部注册表、第三方示例，真实浏览器安装使用与卸载。
## 6. 发行
- [x] 6.1 文档、授权、CI、发行脚本和隔离复建，验收压缩包、依赖及签名。
- [ ] 6.2 Windows、macOS、Linux、Android 真机安装及更新验收。
  - 已在 Ubuntu 24.04 x64 的隔离虚拟桌面验证 DEB 与 AppImage 断网启动及窗口恢复。其他目标已做安装包、架构或签名校验，尚待各平台真机安装及升级验收。
- [x] 6.3 在 .github/workflows 和 scripts 增加手动跨平台打包，校验目标架构、文件格式和无密钥分发边界。
- [x] 6.4 验收 macOS Intel 和 Apple Silicon 的 DMG、Linux x64 和 ARM64 的 DEB 与 AppImage、Windows ARM64 的 NSIS、Android ARM64 的本机签名 APK。保持正式发布渠道独立。
- [x] 6.5 私有 Actions 打包、签名与架构验收，生成版本目录、各平台清单和摘要。
- [x] 6.6 website 和 infrastructure 增加响应式下载页与分发路由，验证推荐、校验值、扫码和全部下载。
- [x] 6.7 发布并验证线上字节、Windows 签名更新和私有 Release。
- [x] 6.8 对照 packages.yml、release.yml 和 scripts 下的构建与验签脚本，在 docs/releasing.md 和 plugin-platform 规范固化各端打包方式。用现有发行产物隔离复核矩阵、命令和清单，执行规范检查。

1.0.7 已核对九份公网安装包及七个架构索引、Windows x64 签名更新与推送、Android 证书连续性和私有 Release 的 14 个附件。Chromium 验证推荐、窄屏布局和二维码。两种 Linux x64 安装包在隔离 Ubuntu 虚拟桌面通过断网启动及窗口恢复。6.2 真机验收仍待完成。
