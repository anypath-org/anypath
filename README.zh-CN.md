<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>离线用工具，按需连接自己的服务器。</p>

[English](README.md) · **简体中文**

[下载 Windows 版](https://anypath.org/download) · [使用文档](https://docs.anypath.org/) · [插件市场](https://plugins.anypath.org/)
</div>

在电脑上随手记下灵感，用手机给家里的电脑发送下载任务，或让 AI 把每日简报写入看板。先从本地工具开始，需要跨设备使用时再连接自托管空间。

1.0.1 原生客户端把所有页面打包在本机，连接空间时在同一窗口切换数据。浏览器继续使用完整版服务。仅部署 API 和从 1.0.0 升级的注意事项见[平台指南](docs/platform.md)。

![空间概览，使用模拟下载任务和导入记录](docs/screenshots/overview.png)

## 两分钟上手

1. 在 Windows 10 或 11 x64 上[安装 AnyPath](https://anypath.org/download)，需 WebView2 运行时。
2. 打开「插件中心」，安装「随手记」并写下第一条笔记。无需注册，笔记保存在当前设备。
3. 有服务器时，在首页输入自己的 HTTPS 根地址或扫描邀请二维码。核对域名后登录。官网和更新站不提供个人空间登录。

截图来自 Web 界面，使用模拟数据。

## 设备与功能

| 你想做的事 | 需要准备 |
| --- | --- |
| 离线记笔记、计数、计算 | 本地空间和对应插件 |
| 在手机上发起 PikPak 下载 | 自托管空间、已配对的 Windows 电脑和 rclone |
| 在 Android、macOS 或 Linux 查看文件和任务 | 用浏览器打开空间地址 |
| 让脚本或 AI 写入看板 | 单独配置写入令牌 |
| 单向分发或双向同步目录 | 桌面本地空间的文件同步插件，或独立的 Syncthing |

![深色模式下的插件中心](docs/screenshots/plugins.png)

## 启动临时空间

准备 Bash、Go 1.26+、Node.js 22.18+、Python 3、rclone、OpenSSL 和 curl。在仓库根目录运行以下命令。

```sh
npm ci
npm --prefix web ci
ANYPATH_SQLITE=1 npm run dev
```

打开[本地工具](http://127.0.0.1:8080/?local=1)，或使用终端显示的临时账号登录[测试空间](http://127.0.0.1:8080/)。演示使用模拟网盘，停止后清理临时服务数据。

长期运行请阅读[部署、开发与测试](docs/setup.md)。管理员账号、下载设备密钥、AI 写入令牌应分别保管。

## 开发插件

1.0.2 起，PikPak、本地文件、下载任务、数据看板、文件同步指南和 Windows 按键重映射默认以独立插件安装。在「插件中心」可按空间停用、卸载、安装、升级或回滚。

从[插件模板](https://github.com/anypath-org/plugin-template)或[示例清单](examples/plugins/)开始。安装前请检查所需权限，并通过可信渠道核对发布者指纹。详见 [SDK 指南](docs/platform.md#开发插件)。

## 更新与许可

Windows 版从[官方更新源](https://releases.anypath.org/updates/windows/latest.json)获取新版，切换空间不会改变更新源。签名校验通过后由你确认安装。安装包尚未使用 Windows Authenticode 代码签名。

[参与贡献](CONTRIBUTING.md) · [发行流程](docs/releasing.md) · [许可协议](LICENSE) · [授权范围](NOTICE)
