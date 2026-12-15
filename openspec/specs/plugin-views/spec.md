# plugin-views Specification

## Purpose

规定宿主接受哪些插件视图、拒绝哪些已停用的视图，以及内置市场和示例目录提供哪些插件，避免与主线无关的演示插件出现在市场中。

## Requirements

### Requirement: 不提供演示插件
内置市场和示例目录 SHALL 不包含随手记（org.anypath.notes）、计数器（org.anypath.counter）和乘法计算器（org.anypath.multiply）。

#### Scenario: 打开插件中心
- **WHEN** 用户在任意空间打开插件中心
- **THEN** 内置市场不出现随手记、计数器和乘法计算器，设备概况、导入统计及六个业务插件照常可装

### Requirement: 移除演示视图
宿主 SHALL 拒绝声明 `note`、`counter` 或 `calculator` 视图的插件包；脚本视图 SHALL 继续支持受限 WASM 计算。

#### Scenario: 导入演示视图包
- **WHEN** 用户导入签名有效、view 为 note、counter 或 calculator 的插件包
- **THEN** 插件中心提示包无效，不安装

#### Scenario: 已安装演示插件的空间升级
- **WHEN** 存储中已有随手记等演示视图插件
- **THEN** 这些插件移入隔离区且不显示在侧栏，其余插件、开关和授权保持不变

#### Scenario: 脚本视图调用计算模块
- **WHEN** 脚本插件附带受限 WASM 并调用 `anypath.calculate(6, 7)`
- **THEN** 返回 42
