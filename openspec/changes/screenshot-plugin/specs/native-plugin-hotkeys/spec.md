# Spec Delta

## Purpose

让原生插件使用由宿主注册、由用户管理的全局快捷键，动作交给它的本机程序。

## ADDED Requirements

### Requirement: 原生插件声明快捷键
原生插件 SHALL 能用 `hotkeys` 字段和 `hotkeys` 权限声明全局快捷键，字段规则与网页插件相同，且不需要 `background` 权限。字段与权限不一致的包 MUST 被客户端和设备程序拒绝。

#### Scenario: 合法声明
- **WHEN** 官方签名的原生清单同时含有效的 `hotkeys` 字段和权限
- **THEN** 包通过校验，安装确认框列出动作名称和实际按键

#### Scenario: 声明不一致
- **WHEN** 清单只有字段或只有权限
- **THEN** 包被拒绝

#### Scenario: 网页插件
- **WHEN** 网页插件声明快捷键但没有 `background` 权限
- **THEN** 包仍被拒绝

### Requirement: 动作交给本机程序
按下已注册的快捷键时，宿主 SHALL 向该插件的本机程序发送 `POST /local/hotkey`，内容只含动作标识，不论主窗口是否可见。其他设备 MUST NOT 能调用该接口。

#### Scenario: 主窗口隐藏
- **WHEN** 主窗口隐藏在托盘，用户按下插件的快捷键
- **THEN** 本机程序收到一次对应动作

#### Scenario: 程序未运行
- **WHEN** 程序正在下载、启动或已失败时按下快捷键
- **THEN** 动作不排队、不在稍后补发，宿主提示插件尚未就绪

### Requirement: 改键与注销
原生插件的快捷键 SHALL 与网页插件使用相同的改键、停用和冲突规则，并在切换空间、停用、卸载或收回权限时注销。

#### Scenario: 与其他插件冲突
- **WHEN** 原生插件的按键已被占用
- **THEN** 该动作显示「已被占用」并可改键，其他动作不受影响

#### Scenario: 停用插件
- **WHEN** 用户停用插件后按下原快捷键
- **THEN** 程序不会被触发，按键不再被 AnyPath 占用
