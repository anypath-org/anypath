# Spec Delta

## Purpose

在账号内的设备间使用对方开放的 TCP 端口，不暴露到公网。

## ADDED Requirements

### Requirement: 由目标设备决定开放什么
设备 SHALL 默认不开放任何端口。开放列表 SHALL 只能在该设备本机修改，其他设备 SHALL 只能连接列表中的项目，不能指定地址或端口。

#### Scenario: 刚安装
- **WHEN** 插件刚安装
- **THEN** 其他设备看不到任何可用的端口

#### Scenario: 取消开放
- **WHEN** 用户在目标设备上移除一项
- **THEN** 经它建立的连接立即断开，之后不能再连接

### Requirement: 在本机使用
打开后，插件 SHALL 在 `127.0.0.1` 的一个端口接收连接并转发到目标，双向数据 SHALL 完整且按序。网页类项目 SHALL 能一键在浏览器打开。

#### Scenario: 打开另一台设备上的网页
- **WHEN** 用户打开对方开放的网页
- **THEN** 本机浏览器经 `127.0.0.1` 打开它，WebSocket 也能使用

#### Scenario: 端口被占用
- **WHEN** 本机的同一端口已被占用
- **THEN** 换一个端口，并显示实际端口

#### Scenario: 目标服务没有运行
- **WHEN** 对方的端口连不上
- **THEN** 界面说明对方设备上的服务没有响应

### Requirement: 恢复
已打开的转发 SHALL 在客户端重启后恢复。目标离线时 SHALL 保留，对方上线后可直接使用。

#### Scenario: 对方重新上线
- **WHEN** 目标设备离线后又上线
- **THEN** 不用重新打开，新的连接可以使用

### Requirement: 说明线路
界面 SHALL 显示当前是直连、加密中继还是经空间服务器转发，后者 SHALL 说明有限速和流量限制。

#### Scenario: 经空间服务器
- **WHEN** 两台设备无法组网
- **THEN** 转发仍可用，并说明速度受限

### Requirement: 命令行
没有界面的服务器 SHALL 能用命令行查看、开放和取消开放。

#### Scenario: 服务器开放 8080
- **WHEN** 运行 `anypath-agent plugin exec org.anypath.business.forward open 8080 后台`
- **THEN** 正在运行的程序立即开放该端口
