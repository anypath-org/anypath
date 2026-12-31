## 1. 程序（plugins 仓库 `menubar-service/`）

- [x] 1.1 名单处理 `src/list.rs` 与状态 `src/core.rs`，先写测试：只改目标应用、其余字段不变、用户自己关掉的不动、先记录后写入、格式不同时不写。验收：`cargo test`
- [x] 1.2 macOS 部分 `src/sys/macos.rs`：读写名单、授权、箭头图标、应用名称与图标、自动收回；`src/http.rs` 本机接口；停止时恢复。验收：`cargo clippy --target aarch64-apple-darwin -- -D warnings`
- [x] 1.3 工作流 `.github/workflows/menubar.yml` 与 `menubar/system.test.mjs`：在 macOS 26、27 虚拟机上用真实名单收起、展开、停止后恢复。验收：两个系统通过。结果（2026-12-31，运行 52899757992）：macOS 26.7.3、27.0.1 通过，收起和展开在 1 秒内生效；首次授权窗口和由 AnyPath 启动的情形测不到

## 2. 界面（plugins 仓库 `menubar/`）

- [x] 2.1 插件页：授权、展开收起、快捷键、自动收回、应用列表，中英文。先写 `local.test.mjs`。验收：测试与 `language.test.mjs` 通过，电脑与窄窗口截图核对
- [x] 2.2 `build.mjs`、清单、README。验收：`check.mjs`

## 3. 上架

- [x] 3.1 签名上架 1.0.0（macOS arm64，临时签名）。验收：公网下载内容与签名清单一致。结果（2026-12-31）：已上架，公网核对一致
- [ ] 3.2 macOS 27.2.1 真机：首次授权、收起与展开、重启 AnyPath 后仍有权限、停用后恢复。——用户本人操作
- [ ] 3.3 Developer ID 签名。受阻：证书申请中
