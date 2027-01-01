## 1. 程序（plugins 仓库 `stickers-service/`）

- [x] 1.1 `src/library.rs`、`src/pictures.rs`：导入、去重、转换格式、缩略图、标签、删除、使用次数，先写测试。验收：`cargo test`
- [x] 1.2 `src/search.rs`：名称、标签、图上文字、拼音。验收：`cargo test`
- [x] 1.3 `src/view.rs`、`src/window.rs`：网格、输入、右键菜单、改标签、选中动图播放。验收：`cargo test`，截图核对
- [x] 1.4 `src/clipboard.rs`、`src/sys/`：读写剪贴板、系统识别文字。验收：两个目标的 `cargo clippy -- -D warnings`
- [x] 1.5 `src/http.rs`：插件页接口。验收：`stickers/local.test.mjs`

## 2. 界面（plugins 仓库 `stickers/`）

- [x] 2.1 插件页：导入、粘贴、查找、批量标签、删除、快捷键，中英文。验收：`local.test.mjs`、`language.test.mjs`，电脑与窄窗口截图核对
- [x] 2.2 `build.mjs`、清单、README。验收：`check.mjs`

## 3. 真实系统与上架

- [x] 3.1 工作流 `.github/workflows/stickers.yml` 与 `stickers/system.test.mjs`：Windows、macOS 虚拟机上用真实按键打开、复制、粘贴到另一个应用，核对剪贴板、识别文字和焦点。验收：全部通过（2027-01-01 通过。macOS 27 虚拟机上系统自带的文字识别本身报错，只核对了插件会跳过；27 上的识别效果待真机确认）
- [x] 3.2 签名上架 1.0.0（Windows x64、macOS arm64）。验收：公网下载内容与签名清单一致
- [ ] 3.3 真机：把动图粘贴到微信、QQ 等常用聊天软件，逐个记录是否仍是动图。——用户本人操作
