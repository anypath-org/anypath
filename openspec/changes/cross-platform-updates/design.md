## Context
1.0.9 的应用内更新只覆盖 Windows x64：更新代码、依赖和权限都限定在 `cfg(windows)`，清单只有 `windows-x86_64` 一项。渠道规则见 [0007 正式与测试发行渠道](../../../docs/decisions/0007-release-channels.md)。Tauri 2.13 的 updater 插件支持 Windows NSIS、macOS `.app.tar.gz` 和 Linux AppImage，不支持 Android。

## Goals / Non-Goals
- 目标：六个新增平台与 Windows x64 共用渠道、签名和提示流程。旧客户端不受影响。发行机继续掌握唯一的签名私钥。
- 非目标：Apple 公证、apt 软件源、Android 静默安装和后台检查、非 Windows 平台的代理设置。

## Decisions

### 清单与安装包
沿用 `/updates/windows/` 与 `/updates/windows-beta/` 两个目录，因为 1.0.9 及更早客户端固定读取这两个地址。目录名只是历史标识，不再表示平台。每个渠道的 `latest.json` 包含七个条目：

| 条目 | 安装包 |
| --- | --- |
| `windows-x86_64` | `AnyPath_X.Y.Z_x64-setup.exe` |
| `windows-aarch64` | `AnyPath-X.Y.Z-Windows-arm64.exe` |
| `darwin-x86_64` / `darwin-aarch64` | `AnyPath-X.Y.Z-macOS-{x64,arm64}.app.tar.gz` |
| `linux-x86_64-appimage` / `linux-aarch64-appimage` | `AnyPath-X.Y.Z-Linux-{x64,arm64}.AppImage` |
| `android-aarch64` | `AnyPath-X.Y.Z-Android-arm64.apk`（已签名） |

安装包与其 `.sig` 放在渠道目录。正式版同样复制到测试目录。客户端用 `Feed::package(version, target)` 计算唯一允许的地址，拒绝清单中的其他地址。条目名由客户端按平台显式指定，不依赖插件推断。

替代方案是让清单指向 `/clients/X.Y.Z/` 已有的下载文件，从而省去复制。但 macOS 更新包不属于下载站文件，下载目录的文件集合也被发行检查固定，因此没有采用。

### 签名
CI 不接触私钥。`.app.tar.gz` 由 macOS 构建任务用 `COPYFILE_DISABLE=1 tar -czf` 生成，一并上传为工件。发行机签好 APK 后，用 `tauri signer sign --app-version X.Y.Z` 为六个新增文件生成绑定版本的签名。随后由 `scripts/update-release.mjs` 用 minisign 逐个验证，再生成完整清单。Windows x64 仍沿用 `windows-build.sh` 的签名。

### 官方更新配置
官方地址和公钥仍只保存在 `tauri.windows.conf.json`，发行配置脚本和审查脚本不用修改。其他桌面平台启动时，把 `anypath_update_source::official()` 读到的同一份配置注入 Tauri 上下文的 `plugins.updater`，满足插件初始化的必填项。实际检查时，地址和公钥一律取自所选 `Feed`。

### 桌面客户端
- 更新、提示、版本和进度模块改为桌面平台编译，依赖随之移出 `cfg(windows)`。代理配置与快捷键仍只用于 Windows。其他平台直接连接，通过 `Network::direct()` 提供同一接口。
- 推送连接沿用 tungstenite + native-tls。Linux 打开 `native-tls/vendored`，静态链接 OpenSSL，避免 AppImage 和 DEB 依赖系统的 libssl 版本。
- Linux 通过 `tauri::utils::platform::bundle_type()` 区分安装格式。DEB 仍按 AppImage 条目查询版本，但不下载，把状态设为 `manual`，提示从官网下载。
- 插件只在 Windows 上自行重启。macOS 和 Linux 的 `install` 返回后，由客户端调用 `app.restart()`。
- macOS 采用临时签名，更新后代码签名哈希会变化，系统可能要求重新授予权限。这一点写入用户说明。

### Android
- 新建插件 crate `web/src-tauri/android-installer`，结构参照官方移动插件，用 `tauri_plugin::Builder` 指定 `android_path`。Kotlin 部分只做两件事：
  - `fetch`：用系统证书库的 HttpsURLConnection 下载到应用缓存，禁止重定向并限制大小。
  - `install`：用 PackageInstaller 会话安装。没有安装权限时打开「安装未知应用」设置，并返回需要授权。
- 清单解析、地址校验、签名验证和版本绑定都在 Rust 中完成，由 `anypath_update_source::Feed::verify_package` 负责，可在 Linux 上测试。
- 启动时检查一次，之后每 30 分钟检查一次，不建立推送连接。确认安装后，已验签的包仍保留为待安装状态，用户取消系统确认时还能重试。
- Android 更换更新来源后提示重新打开应用，不做进程内重启。

### 权限与界面
- 新增全平台能力 `updates.json`（仅本地主窗口），包含版本、检查与确认、进度和更新来源，替换 `windows-updates.json` 与 `update-source.json`。`windows-network.json` 只保留代理读写。
- 来源设置校验允许 `tauri://localhost`（macOS/Linux）与 `http(s)://tauri.localhost`（Windows/Android），注入提示的来源判断与之一致。
- 设置页移除「手动升级平台」分支，进度轮询不再依赖代理设置是否存在。只有官方或测试渠道上的 Windows x64 提供固定安装包链接，其他平台的手动入口指向官网下载区。
- Android 的提示按钮为「安装」，其他平台为「安装并重启」。

### 发布与校验
- `scripts/windows-publish.sh` 更名为 `scripts/publish-updates.sh`，`npm run windows:publish` 保留为别名。脚本先上传并逐个比对七个安装包和签名，再原子切换清单与 `AnyPath-setup.exe`。正式版高于测试清单时，同样写入测试渠道。
- `verify-channel.mjs` 逐一下载并验证七个条目。GitHub Release 的 `latest.json` 改为完整清单，附件数量不变。

## Risks / Trade-offs
- 已安装 1.0.9 及更早版本的非 Windows x64 用户需要手动升级一次，之后才能自动更新。
- 每个渠道目录约多出 600 MB 安装包，正式版还会复制到测试目录。旧版本由发行者定期清理，当前清单引用的文件必须保留。
- macOS 包放在 `/Applications` 且当前用户无写权限时，插件通过系统授权框替换应用。若用户取消，保留当前版本并提示失败。
- Android 包必须使用同一签名证书，否则系统拒绝安装。发行文档要求核对证书指纹。
- Linux 静态链接 OpenSSL 会增加构建时间和包体积，并需要随依赖更新安全补丁。

## Migration Plan
发布包含本变更的第一个版本后，新增平台的用户需手动安装一次。之后的版本经清单自动推送。若需回退，恢复上一份 `latest.json` 即可。客户端只接受更高版本，不会自动降级。
