## Why

用户想在一台设备上直接看另一台设备共享的视频，而不是先整份下载。现在「文件」只能预览小图片和文本，视频只能下载。插件运行在隔离的框架里，拿不到设备代理的令牌，自己无法把视频流交给播放器。

用户选定两种方式一起做（2026-12-18）：客户端内置播放器（A），以及交给电脑或手机上已装的播放器（B）。转码（C）以后再定。

## What Changes

- 新增插件接口 `anypath.play(device, service, path, name)`：插件只说明播放哪个文件，客户端在自己的页面上打开播放器，边下边播、可拖动进度。插件拿不到令牌和播放地址。
- 客户端播放器：用系统自带网页引擎的 `<video>`/`<audio>` 播放，不打包解码库。格式不支持或读取失败时说明原因，并提供下面的外部播放方式。
- 外部播放器：
  - 电脑：列出本机已装的常见播放器（macOS 的 IINA、VLC、mpv，Windows 的 PotPlayer、VLC、mpv、MPC-HC/MPC-BE，Linux 的 mpv、VLC），选一个打开；另可复制播放地址，粘贴到任何支持网络地址的播放器。
  - Android：交给系统的「打开方式」，由用户选 VLC、MX Player 等。
  - 浏览器版只有内置播放器和下载。
- 播放地址只对一个文件有效：只读、有时限，AnyPath 退出后失效，不暴露设备代理的令牌。
- 「文件」和「网盘」（共用同一套界面）：音视频文件点开即播放，菜单里有「播放」；旧客户端没有该接口时仍然下载。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `device-services`：新增播放设备上的音视频、交给本机播放器、播放地址的范围。
- `file-manager-plugin`：新增播放音视频。
- `drives-plugin`：新增播放网盘中的音视频（与「文件」共用界面，只播放本机添加的网盘）。

三项能力由尚未归档的 `file-plugins`、`drives-plugin` 引入，本变更在它们之后归档。

## Impact

- 设备程序（Go）：`internal/mesh/proxy.go` 接受单文件的播放地址。桌面的 `anypath-agent` 与 Android 的 `libanypathnode.so` 共用。
- 客户端：`web/src/platform/web/`（接口与权限）、新增播放器组件、`web/src-tauri/src/`（生成播放地址、查找并启动播放器）、Android 原生层（打开方式）、`packages/sdk-js/anypath-web.d.ts` 与 `docs/platform.md`。
- 插件：plugins 仓库 `files/`（`main.js`、`logic.js`），「文件」与「网盘」各出一个版本。
- 不改服务端：经服务器转发时已传递 Range。
- 安装包体积基本不变，不打包播放器或解码库。
- 发布：需新客户端，按默认只发 macOS arm64 与 Windows x64；Android 实现但不单独发版，除非用户要求。插件上架需用户授权。
