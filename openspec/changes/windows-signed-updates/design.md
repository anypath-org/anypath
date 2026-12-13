# Design

## Context
参考 docs/decisions/0001-platform.md。VPS 已由 Nginx 监听 80 与 443，Windows 端只需要固定服务地址。

## Goals / Non-Goals
Windows x64 使用当前用户安装模式，保留单独的后台工具。更新校验针对 Tauri，不替代 Authenticode。

## Decisions
原生 Rust 负责检查、验签及持有待安装包。客户端内置脚本在主窗口左下角展示非模态提示，绑定真实点击和本次进程随机凭证。只接受当前待处理版本的选择，网页无权指定安装文件或地址。固定域名与更新路径，仅接受新版本的签名产物。私钥单独保存。先写入版本化安装文件，最后原子切换清单。应用容器仅绑定本机端口，Nginx 负责证书及静态分发。

## Risks / Trade-offs
证书或网络错误时延后重试。丢失签名密钥时须手动重装。交叉编译机器无法证明 Windows 真实安装和重启结果。

## 正式发行
AnyPath 1.0.0 使用 org.anypath.app 和 AnyPath.exe，沿用现行验签公钥。正式版本号低于最近的测试版，应用标识也已更改，因此手动换装，不尝试降级，不迁移或删除本机数据。新旧版本不并存使用。

## 更新来源
工作空间和更新来源相互独立。官方与自托管均使用同源 /updates/windows/latest.json、版本化安装包与 /ws/releases。只使用 WINDOWS_MANIFEST，不接受命名渠道。禁用模式不联网检查。发布前验证签名、版本和下载字节。发行私钥留在本机。服务迁移继续使用原数据库卷与部署凭据。
