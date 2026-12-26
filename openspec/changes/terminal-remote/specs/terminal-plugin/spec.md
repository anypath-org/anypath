# Spec Delta

## ADDED Requirements

### Requirement: 远程连接
插件 SHALL 能保存服务器并用系统的 SSH 程序连接，也能连接用户 SSH 配置里的主机。插件 MUST NOT 读取或保存密码，MUST NOT 替用户接受服务器指纹，MUST NOT 修改用户的 SSH 配置。

#### Scenario: 添加并连接
- **WHEN** 用户填写「用户名@地址」，点「保存并连接」
- **THEN** 新标签里开始连接，之后可从「远程连接」菜单一点即连

#### Scenario: 已有配置
- **WHEN** `~/.ssh/config` 或它引用的文件里有具体的主机名
- **THEN** 菜单列出这些主机，不列出含通配符的条目

#### Scenario: 无效地址
- **WHEN** 地址为空、以 `-` 开头或含空白和引号
- **THEN** 拒绝保存并说明格式

#### Scenario: 没有 SSH 程序
- **WHEN** 电脑上没有 `ssh`
- **THEN** 说明怎么安装，不打开空白标签

#### Scenario: 分屏
- **WHEN** 用户在远程连接里分屏
- **THEN** 新的一格连接同一台服务器

### Requirement: 断线与重新连接
远程连接断开或没有连上时，插件 SHALL 保留已有输出并提供重新连接。

#### Scenario: 断开
- **WHEN** 连接断开
- **THEN** 该终端显示说明和「重新连接」，按回车即在原处重新连接；用户没在看时另发一条通知

#### Scenario: 正常退出
- **WHEN** 用户在服务器上正常退出
- **THEN** 该终端关闭

#### Scenario: 关闭
- **WHEN** 用户关闭没有保持会话的连接
- **THEN** 先确认

### Requirement: 保持会话
用户 SHALL 能为服务器选择保持会话，断线后任务继续运行。

#### Scenario: 断线后重连
- **WHEN** 保持会话的连接断开后重新连接
- **THEN** 回到原来的画面，其间运行的命令没有中断

#### Scenario: 同一台服务器打开两处
- **WHEN** 用户对同一台服务器打开第二个标签或分屏
- **THEN** 两处是不同的会话，各自重新连接后仍回到各自的画面

#### Scenario: 服务器没有 tmux
- **WHEN** 服务器上没有 tmux
- **THEN** 说明无法保持会话，并照常打开 shell
