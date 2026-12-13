# workspace-ui Specification

## Purpose

个人空间为桌面和手机提供统一的导航、数据概览和个性化外观，帮助用户从首页快速查看远端文件与当前任务，清楚判断设备可用性。

## Requirements

### Requirement: 个人空间导航
用户登录后 SHALL 看到首页并能访问 PikPak、本地文件、下载任务、数据看板、文件同步、我的设备和设置。

#### Scenario: 手机导航
- **WHEN** 用户在 360 像素宽浏览器中打开导航并逐页切换
- **THEN** 各页没有横向溢出，文件操作和退出可达

#### Scenario: 桌面快捷导航
- **WHEN** 用户按 Ctrl 或 Cmd 加 K 并选择匹配的页面
- **THEN** 打开该页并关闭快捷导航

### Requirement: 真实状态
首页 SHALL 展示来自设备和看板的概览，设备页面说明连接情况，同步页面说明独立配置边界。

#### Scenario: Windows 不可达
- **WHEN** 设备状态接口返回 503 但看板可用
- **THEN** 明确提示未连接，用户仍可查看导入记录

### Requirement: 外观偏好
界面 SHALL 提供浅色、深色和跟随系统三种模式。

#### Scenario: 保留选择
- **WHEN** 用户选择深色后刷新页面
- **THEN** 浏览器继续应用深色模式
