# Spec Delta

## Purpose

在电脑上判断网络问题出在哪里，比较代理与直连。

## ADDED Requirements

### Requirement: 比较代理与直连
插件 SHALL 显示直连和代理各自的出口 IP 与归属地，并 SHALL 对同一组网站分别给出两条线路的耗时或失败原因。没有配置代理时 SHALL 只显示直连。

#### Scenario: 只有代理能打开
- **WHEN** 某网站直连超时、经代理正常
- **THEN** 该行直连处写明超时，代理处显示耗时

#### Scenario: 没有代理
- **WHEN** 客户端和插件都没有设置代理
- **THEN** 不出现代理一列，并说明在哪里设置

### Requirement: 测延迟
插件 SHALL 连续测量一个主机并显示每次结果、丢包率、最低、平均、最高和抖动，可随时停止。测量方式（ICMP 或 TCP 端口）SHALL 写明。

#### Scenario: 指定端口
- **WHEN** 输入 `example.com:22`
- **THEN** 测量建立 TCP 连接的耗时

### Requirement: 查 DNS
插件 SHALL 同时向系统解析和多个公共服务器查询所选类型的记录，并排显示结果和耗时。用户 SHALL 能添加一个自己的服务器。

#### Scenario: 某个服务器不回答
- **WHEN** 其中一个服务器超时
- **THEN** 其他结果照常显示，该服务器写明超时

### Requirement: 测速
插件 SHALL 在用户点击后测下载和上传速度，可选线路，过程中显示当前速度，结束后显示用掉的流量，并可随时停止。

#### Scenario: 停止
- **WHEN** 测速中用户点停止
- **THEN** 立即停止传输

### Requirement: 只在需要时联网
插件 SHALL 只在用户打开概况或开始测量时访问外部服务，SHALL NOT 在后台定时访问。

#### Scenario: 插件在后台
- **WHEN** 插件页面没有打开
- **THEN** 程序不发出任何请求
