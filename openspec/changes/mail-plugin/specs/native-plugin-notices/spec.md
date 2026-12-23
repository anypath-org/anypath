# Spec Delta

## Purpose

让原生插件的程序经宿主显示系统通知，由用户授权并可随时收回。

## ADDED Requirements

### Requirement: 声明通知权限
原生插件 SHALL 能声明 `notifications` 权限，且不需要 `background`。安装确认框 SHALL 列出该权限。

#### Scenario: 合法声明
- **WHEN** 官方签名的原生清单声明 `notifications`
- **THEN** 客户端和设备程序都接受该包

#### Scenario: 其他网页权限
- **WHEN** 原生清单声明 `sync` 或 `background`
- **THEN** 包被拒绝

### Requirement: 程序请求通知
程序在报告地址之后，每向标准输出写一行有效的通知请求，宿主 SHALL 显示一条系统通知，标题为插件名称，不论主窗口是否可见。

#### Scenario: 主窗口隐藏
- **WHEN** 主窗口在托盘，已授权的程序请求通知
- **THEN** 系统显示该通知

#### Scenario: 未授权
- **WHEN** 清单没有声明权限，或用户已收回权限
- **THEN** 不显示通知，程序继续运行

#### Scenario: 过多或无效
- **WHEN** 一分钟内请求超过 10 条，或标题、正文超长，或该行不是通知请求
- **THEN** 多余或无效的请求被丢弃，其他插件不受影响

### Requirement: 本机请求互不阻塞
宿主 SHALL 并行处理发给原生插件程序的本机请求。

#### Scenario: 一个插件很慢
- **WHEN** 一个插件的本机请求尚未返回
- **THEN** 对其他插件的请求照常得到响应
