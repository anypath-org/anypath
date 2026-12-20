<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>离线用工具，按需连接自己的服务器。</p>

[English](README.md) · **简体中文**

[下载客户端](https://anypath.org/#downloads) · [使用文档](https://docs.anypath.org/) · [插件市场](https://plugins.anypath.org/)
</div>

把自己的电脑、手机和服务器连成一个设备网络，在任意一台上只读访问其他设备共享的目录。功能以签名插件提供，每个空间都有服务器：登录官方账号，或连接自己的服务器。

1.0.1 原生客户端把所有页面打包在本机，连接空间时在同一窗口切换数据。浏览器继续使用完整版服务。仅部署 API 和从 1.0.0 升级的注意事项见[平台指南](docs/platform.md)。

![空间概览（旧版界面截图）](docs/screenshots/overview.png)

## 两分钟上手

1. 在 Windows 10 或 11 x64 上[安装 AnyPath](https://anypath.org/download)，需 WebView2 运行时。
2. 有服务器时，在首页输入自己的 HTTPS 根地址或扫描邀请二维码。核对域名后登录。官网和更新站不提供个人空间登录。

截图来自旧版 Web 界面，其中的下载任务和导入记录已随插件下架移除。

## 设备与功能

> 官方插件正在逐个重新设计。1.0.10-beta.6 起，PikPak、本地文件、下载任务、数据看板和文件同步的插件与功能代码都已删除，包括设备程序的网盘下载、服务端的下载转发、配对通道和记录写入接口。

| 你想做的事 | 需要准备 |
| --- | --- |
| 在各设备间只读访问共享目录 | 任一空间的账号，各设备登录同一账号；服务器运行 `anypath-agent` |
| Windows 全局按键重映射 | Windows 客户端和按键重映射插件 |
| 运行自己写的页面或脚本插件 | 任意空间，在插件中心导入签名包 |
| 自己掌握登录入口和设备网络 | 自建空间：一台有公网地址的服务器，发信可选 |

![深色模式下的插件中心](docs/screenshots/plugins.png)

## 启动临时空间

准备 Bash、Go 1.26+、Node.js 22.18+ 及 pnpm 10（运行 `corepack enable` 即使用 `package.json` 指定的版本）、Python 3、OpenSSL 和 curl。在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm run dev
```

使用终端显示的临时账号登录[测试空间](http://127.0.0.1:8080/)。停止后清理临时文件。

长期运行请阅读[部署、开发与测试](docs/setup.md)。自建空间与官方空间是同一套服务端，只是配置不同；账号可以开放邮箱注册，也可以由管理员在服务器上用 `anypath-server account add` 添加。

## 开发插件

功能以独立签名的插件提供，在「插件中心」可按空间停用、卸载、安装或升级。目前官方只提供 Windows 按键重映射，其余官方插件已下架并删除，待重新设计。

从[插件模板](https://github.com/anypath-org/plugin-template)或[示例清单](examples/plugins/)开始。安装前请检查所需权限，并通过可信渠道核对发布者指纹。详见 [SDK 指南](docs/platform.md#开发插件)。

## 更新与许可

Windows x64 版从[官方更新源](https://releases.anypath.org/updates/windows/latest.json)获取新版，切换空间不会改变更新源。签名校验通过后由你确认安装。安装包尚未使用 Windows Authenticode 代码签名。

[参与贡献](CONTRIBUTING.md) · [发行流程](docs/releasing.md) · [许可协议](LICENSE) · [授权范围](NOTICE)
