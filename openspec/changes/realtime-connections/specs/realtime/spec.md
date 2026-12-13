# Spec Delta
## Purpose
降低状态刷新和新版通知延迟。
## ADDED Requirements
### Requirement: 实时刷新
网页 SHALL 在登录后订阅同源事件，受保护数据仍通过会话接口读取。
#### Scenario: 数据变更
- **WHEN** 写入记录、设备上下线或下载进度变化
- **THEN** 页面按类别自动刷新，合并重复通知
#### Scenario: 断线恢复
- **WHEN** WebSocket 不可用或心跳中断
- **THEN** 通过 HTTP 定期补读并重连，恢复后立即读取最新状态和记录
#### Scenario: 隔离
- **WHEN** 无有效会话或只持 AI 写入密钥
- **THEN** 拒绝订阅管理员事件和设备接入
### Requirement: Windows 版本提醒
Windows 原生客户端 SHALL 在启动、收到新版通知、手动检查及每三十分钟兜底时检查固定 HTTPS 清单，仅在下载并验签后请求用户确认安装。
#### Scenario: 新版发布
- **WHEN** 清单切换为更高版本
- **THEN** 公开通道通知版本号，重连时发送当前版本，检查串行执行
#### Scenario: 用户取消
- **WHEN** 用户取消或校验失败
- **THEN** 不执行安装，重连不重复提示同一已取消版本
#### Scenario: 设置内检查
- **WHEN** 在支持该入口的 Windows 客户端打开设置
- **THEN** 版本号和检查更新按钮位于设置页，顶部不再创建原生菜单栏。检查期间按钮不可重复提交，普通浏览器隐藏该行
