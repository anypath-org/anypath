# 参与 AnyPath

先阅读 README.md、docs/platform.md 和 AGENTS.md。新行为请提供 OpenSpec 变更和自动化测试。插件作者从 examples/plugins 开始，使用独立测试身份和临时存储。提交前运行 pnpm run check、pnpm run platform:test 及适用的冒烟测试。审查 scripts/source-files.txt 中的文件范围，避免提交真实数据或签名密钥。说明实际验证的系统、失败条件和兼容影响。

提交原创贡献时请确认有权按对应目录的许可分发。保留第三方版权说明。安全漏洞按 SECURITY.md 通过 GitHub 私密漏洞报告提交。涉及凭据或用户私人文件的问题请私下通知维护者，不在公开问题中粘贴配置、下载路径或未脱敏日志。
