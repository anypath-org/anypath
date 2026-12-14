# 安全策略 / Security Policy

## 支持的版本

安全修复只发布到最新的正式版本（`vX.Y.Z` 发行标签）。请先升级到最新版本，确认问题仍然存在后再报告。

## 报告漏洞

请勿在公开 Issue、讨论区或 Pull Request 中披露漏洞细节。

请通过 GitHub 私密漏洞报告提交：打开本仓库的 **Security → Report a vulnerability**（<https://github.com/anypath-org/anypath/security/advisories/new>）。

报告中请尽量包含：

- 受影响的组件（服务端、Web、桌面或移动客户端、插件运行时、更新通道等）和版本；
- 复现步骤或概念验证，以及实际影响；
- 运行平台和相关配置（请脱敏，不要附带真实密钥、rclone 配置、下载路径或私人文件）。

维护者会尽快确认收到报告，评估后在私密公告中与你沟通修复进度。修复发布后再公开披露，并在征得同意后致谢报告者。

## 范围

以下问题尤其欢迎报告：

- 管理员、AI 写入和设备凭据之间的隔离被绕过；
- 认证、会话或设备配对缺陷；
- 插件脚本沙箱逃逸或越权访问设备能力；
- 更新包签名校验被绕过或更新通道被劫持；
- 路径穿越、越权读写网盘或本地文件。

---

## Reporting a vulnerability (English)

Please do not disclose vulnerabilities in public issues, discussions or pull requests. Use GitHub private vulnerability reporting instead: **Security → Report a vulnerability** (<https://github.com/anypath-org/anypath/security/advisories/new>). Include the affected component and version, reproduction steps and impact, and redact any credentials or personal data. Only the latest release receives security fixes.
