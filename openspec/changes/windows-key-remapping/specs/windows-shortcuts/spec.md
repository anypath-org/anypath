# Spec Delta
## Purpose
让用户在 Windows 客户端运行期间，用自选快捷键触发截图等常用系统操作，并且能在本机独立管理多组配置。
## ADDED Requirements
### Requirement: 本地映射管理
Windows 客户端 SHALL 在设置页支持多组映射的添加、编辑、启停、删除及本地保存。
#### Scenario: 首次使用
- **WHEN** 首次在 Windows 客户端打开设置
- **THEN** 显示默认关闭的 Ctrl+Alt+A 到 Win+Shift+S 映射，普通网页隐藏本项
#### Scenario: 保存和恢复
- **WHEN** 用户确认保存并重新启动应用
- **THEN** 从本机配置恢复启用的组合，删除全部后保持为空
#### Scenario: 冲突
- **WHEN** 组合重复、互相触发或被其他程序占用
- **THEN** 提示原因，保留之前生效的映射
### Requirement: 全局触发
客户端 SHALL 在运行期间注册已启用的全局组合键，退出后失效。
#### Scenario: 截图
- **WHEN** 应用在后台，用户按下并释放已启用的 Ctrl+Alt+A
- **THEN** 发送一次 Win+Shift+S 并释放按键，长按不连发
