<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>把自己的电脑、手机和服务器连在一起，需要什么功能就装什么插件。</p>

[English](README.md) · **简体中文**

[下载客户端](https://anypath.org/#downloads) · [使用文档](https://docs.anypath.org/) · [插件市场](https://plugins.anypath.org/)
</div>

同一账号的设备组成一个加密的私有网络，优先直连，不通时走中继。文件、网盘、终端、截图、邮箱等功能都是单独签名的插件，用到哪个装哪个。可以用官方账号，也可以把服务端部署在自己的服务器上，两者是同一套程序。

界面跟随系统语言，支持中文和英文，也可以在设置里选择。

![首页：我的设备和已安装的功能](docs/screenshots/zh/overview.png)

## 开始使用

1. [下载客户端](https://anypath.org/#downloads)，支持 Windows、macOS、Linux 和 Android ARM64。
2. 用邮箱注册官方账号，或在登录页点「切换空间」，填写自建服务器的地址。
3. 打开「插件中心 → 发现」，安装需要的插件。

在其他设备登录同一账号，它们会出现在首页的「我的设备」。没有桌面的 Linux 服务器用[设备程序](https://docs.anypath.org/#server)加入。

## 官方插件

| 文件 | 终端 |
| --- | --- |
| ![在电脑上打开家里服务器的照片](docs/screenshots/zh/files.png) | ![终端连接两台服务器并分屏](docs/screenshots/zh/terminal.png) |
| **云资源** | **模型价格** |
| ![云服务器的监控](docs/screenshots/zh/clouds.png) | ![大模型价格列表](docs/screenshots/zh/models.png) |

| 插件 | 能做什么 | 在哪里用 | 版本 |
| --- | --- | --- | --- |
| 文件 | 浏览、传输其他设备共享的文件夹，把文件夹同步到本机 | 全部平台，共享和同步在电脑、服务器上 | 2.5.0 |
| 网盘 | 使用 PikPak、S3、SMB、WebDAV，自动下载到本机 | 电脑、服务器 | 1.5.0 |
| 代理启动 | 让指定的应用走 HTTP 代理启动 | Windows x64、macOS | 1.1.1 |
| 汇率计算器 | 多币种同时换算 | 全部平台 | 1.1.0 |
| 按键重映射 | 全局快捷键和按键替换 | Windows | 1.1.0 |
| 终端 | 本机终端和 SSH，多标签、分屏、传文件 | 电脑 | 1.7.1 |
| 截图 | 区域、窗口、全屏和长截图，截完直接标注 | Windows x64、macOS arm64（试用） | 1.5.1 |
| 启动器 | 按快捷键或点独立图标查找并打开应用，查看占用空间并卸载 | Windows x64、macOS arm64 | 1.3.0 |
| 菜单栏 | 收起和展开菜单栏里的图标 | macOS arm64 | 1.1.0 |
| 表情包 | 收藏常用图片，按快捷键查找并复制到聊天窗口 | Windows x64、macOS arm64 | 1.0.0 |
| 邮箱 | 收发多个 IMAP 邮箱，新邮件提醒 | 电脑 | 1.1.1 |
| 云资源 | 查看阿里云、谷歌云的服务器、监控和费用，只读 | 电脑 | 1.7.1 |
| 域名 | 查域名能否注册，比较注册商价格 | 电脑 | 1.1.2 |
| 模型价格 | 大模型的官方价、平台报价和费用估算 | 全部平台 | 1.1.0 |
| RSS 阅读 | 订阅网站和博客的更新，各设备同步已读 | 全部平台，需要一台在线的电脑或服务器抓取 | 1.4.2 |
| 端口转发 | 打开其他设备上的网页和服务，不用暴露到公网 | 电脑、服务器 | 1.1.1 |
| 网络工具箱 | 比较代理和直连，测延迟、DNS 和网速 | 电脑 | 1.4.0 |
| 两步验证器 | 保存网站的两步验证码，可加密备份和同步 | 电脑、Android | 1.1.0 |
| 开发工具箱 | JSON、时间戳、编码、正则和二维码 | 全部平台 | 1.1.1 |
| 番茄钟 | 各设备共用一个计时，电脑上有快捷键和提醒 | 全部平台 | 1.1.0 |

这些版本需要 1.0.13 或更高版本的客户端，旧版本请先更新。

![深色模式下的插件中心](docs/screenshots/zh/plugins.png)

## 自建空间

需要一台有公网 IPv4 的服务器、两个域名和 Docker Compose，步骤见[部署指南](docs/setup.md)。发信可选：配置后开放邮箱注册，否则由管理员在服务器上用 `anypath-server account add` 添加账号。

只想在本机试一下，准备 Bash、Go 1.26+、Node.js 22.18+、pnpm 10（`corepack enable`）、Python 3、OpenSSL 和 curl，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm run dev
```

用终端显示的临时账号登录 <http://127.0.0.1:8080/>，停止后临时数据会清除。

## 开发插件

用 HTML、CSS 和 JavaScript 写界面，用自己的密钥签名，在插件中心导入，不需要重新打包客户端。插件在隔离的框架中运行，访问剪贴板、选择文件等操作由用户逐次确认。带本机程序的原生插件只接受官方发布者签名。

从[插件模板](https://github.com/anypath-org/plugin-template)开始，接口见[开发插件](docs/platform.md#开发插件)。官方插件的源码在 [plugins](https://github.com/anypath-org/plugins)，签名包在 [registry](https://github.com/anypath-org/registry)。

## 更新与签名

客户端从 `releases.anypath.org` 检查更新，校验签名后由你确认安装，换空间不会改变更新来源。Linux DEB 只提示新版本，需手动安装。

Windows 安装包没有 Authenticode 签名，macOS 使用临时签名、未经 Apple 公证，首次打开时系统可能会警告。下载后可以用同页的 SHA-256 清单核对。

[参与贡献](CONTRIBUTING.md) · [路线图](ROADMAP.md) · [发行流程](docs/releasing.md) · [安全问题](SECURITY.md) · [许可协议](LICENSE) · [授权范围](NOTICE)
