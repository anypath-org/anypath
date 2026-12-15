# Spec Delta

## ADDED Requirements

### Requirement: 已下架的官方插件
客户端 SHALL 不再内置或在市场提供已下架的官方插件：PikPak、本地文件、下载任务、数据看板、文件同步、设备概况、导入统计。升级后 MUST 把它们从已安装列表和隔离区移除，并 MUST NOT 清除本机的下载文件、网盘设置和同步目录。按键重映射 MUST 保留。

#### Scenario: 升级后的客户端
- **WHEN** 装有 PikPak 和按键重映射的客户端升级到新版并启动
- **THEN** 侧栏和插件中心不再出现 PikPak，按键重映射及其规则保持不变

#### Scenario: 从旧版模块开关迁移
- **WHEN** 仍保存 1.0.2 之前模块开关的客户端升级
- **THEN** 只安装按键重映射

#### Scenario: 重新导入
- **WHEN** 用户导入已下架插件的旧签名包
- **THEN** 客户端拒绝安装并说明该插件已下架

### Requirement: 只保留页面与脚本视图
SDK 与客户端 SHALL 只接受 `page` 和 `script` 两种视图；`page` 的组件只有 `text` 和 `shortcuts`。声明 `records`、`device` 视图或 `records`、`files` 组件的包 MUST 被拒绝。已下架插件的 ID 检查 MUST 先于清单校验，使旧包被移除而不是进入隔离区。

#### Scenario: 旧视图的第三方包
- **WHEN** 用户导入声明 `records` 视图的签名包
- **THEN** 客户端拒绝安装

#### Scenario: 纯文字页面
- **WHEN** 用户导入只含 `text` 组件、不声明权限的页面
- **THEN** 安装成功并显示页面
