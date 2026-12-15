# Spec Delta

## MODIFIED Requirements

### Requirement: 个人空间导航
用户登录后 SHALL 看到首页并能访问插件中心、设置和已安装的插件；官方账号空间另有我的设备。

#### Scenario: 手机导航
- **WHEN** 用户在 360 像素宽浏览器中打开导航并逐页切换
- **THEN** 各页没有横向溢出，设置和退出可达

#### Scenario: 桌面快捷导航
- **WHEN** 用户按 Ctrl 或 Cmd 加 K 并选择匹配的页面
- **THEN** 打开该页并关闭快捷导航

#### Scenario: 自建空间
- **WHEN** 用户登录自建空间
- **THEN** 导航中没有我的设备

## REMOVED Requirements

### Requirement: 真实状态
**Reason**: 首页不再有设备下载和看板概览，同步页面已删除。
**Migration**: 由「首页只显示真实内容」取代。

## ADDED Requirements

### Requirement: 首页只显示真实内容
首页 SHALL 只展示真实存在的内容：已安装插件的入口和空间信息，不显示下载、看板或同步的占位。顶栏在本地模式显示本地模式，在原生客户端的官方账号空间显示本机设备网络状态，其他情况不显示设备状态。

#### Scenario: 没有安装插件
- **WHEN** 用户在没有安装任何插件的空间打开首页
- **THEN** 首页引导前往插件中心，不出现文件、任务或记录统计
