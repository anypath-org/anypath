## 1. 原生通信
- [x] 1.1 web/src-tauri 新增传输库和命令，验证来源、凭据、事件、文件范围与撤销。
## 2. 页面和状态
- [x] 2.1 web/src 单窗口、离线入口、按空间切换与配对，Playwright 测试本地和 Web。
## 3. 集成验证
- [x] 3.1 文档、源码清单与版本，运行规范、构建、模拟网盘、发行校验。
- [ ] 3.2 Windows、macOS、Linux、Android 实机验证配对（仅 Windows）、媒体与文件保存。

- [ ] 3.3 验证 1.0.0 升级路径、私有仓库 CI、签名包、公开下载、版本推送和 GitHub Release。

## 验证记录
- 预览构建已在 Linux 交叉编译 Windows x64。Tauri 更新验签、错误版本与篡改拒绝、解包内容和隐私检查通过，未做 Authenticode 签名。
- npm run check、npm run platform:test、Rust 传输与更新源、SQLite 自动配对和 PostgreSQL 设备测试通过。使用临时凭据与模拟网盘，覆盖 Web 和原生通信层的登录、事件、下载、媒体 Range 和退出。浏览器模拟原生窗口切换与离线状态。
- Docker api 与 web 两个目标在隔离容器验证，根路径分别返回 404 和 200，空间识别正常且未登录会话为 401。
- 3.2 仍需原生设备，重点核对 Windows 凭据保存、系统代理、媒体回环连接、另存文件和安装升级。暂不归档。
