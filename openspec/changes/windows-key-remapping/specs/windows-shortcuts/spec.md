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
- **WHEN** 用户修改映射后重新启动应用
- **THEN** 从本机配置恢复启用的组合，删除全部后保持为空
#### Scenario: 立即生效
- **WHEN** 用户添加、编辑、启停或删除映射
- **THEN** 更改立即保存并生效，没有保存按钮，也不弹出确认框
#### Scenario: 冲突
- **WHEN** 组合重复、互相触发或被其他程序占用
- **THEN** 提示原因，保留之前生效的映射
### Requirement: 录入按键
编辑映射时，客户端 SHALL 允许用户直接在键盘上按下来录入原快捷键和目标快捷键，并保留手动选择。
#### Scenario: 按下录入
- **WHEN** 用户点一下目标快捷键并按下 Ctrl+/
- **THEN** 目标快捷键显示 Ctrl+/，录入结束
#### Scenario: 取消录入
- **WHEN** 录入时按 Esc 或点击别处
- **THEN** 保留原来的按键，编辑窗口不关闭
#### Scenario: 系统占用的组合
- **WHEN** 录入时按下 Win+Shift+S，系统截图打开、窗口失去焦点
- **THEN** 录入结束并提示改用手动选择
#### Scenario: 已启用的映射
- **WHEN** 录入时按下一组已启用的原快捷键
- **THEN** 录入这组按键，不触发它的目标
### Requirement: 可用按键
主键 SHALL 支持字母、数字、F1–F12、空格、Tab、回车、Esc、退格、Insert、Delete、Home、End、翻页键、方向键、PrintScreen 和主键盘区标点。原快捷键 SHALL 包含修饰键，F1–F11 和 PrintScreen 除外；目标 SHALL 允许单个键。
#### Scenario: 单独使用的键
- **WHEN** 用户把 F8 映射到空格
- **THEN** 可以保存
#### Scenario: 不能单独使用
- **WHEN** 原快捷键只有字母 Q
- **THEN** 提示须包含修饰键，不能确定
#### Scenario: 系统保留
- **WHEN** 任一侧为 Ctrl+Alt+Delete，或原快捷键的主键为 F12
- **THEN** 提示原因，不能确定
### Requirement: 全局触发
客户端 SHALL 在运行期间注册已启用的全局组合键，退出后失效。
#### Scenario: 截图
- **WHEN** 应用在后台，用户按下并释放已启用的 Ctrl+Alt+A
- **THEN** 发送一次 Win+Shift+S 并释放按键，长按不连发
