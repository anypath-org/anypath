# 目录同步

## Purpose

在 VPS、Mac 和 Windows 上分别配置共享目录，复用独立运行的 Syncthing 完成服务端单向下发或多端双向同步。

## Requirements

### Requirement: 新建共享目录
配置工具 SHALL 接受绝对路径、文件夹 ID、已配对设备 ID 和同步模式，通过本机 Syncthing API 新增目录。

#### Scenario: 已有目录
- **WHEN** 相同 ID 已存在
- **THEN** 停止并保留原配置

#### Scenario: 设备未配对
- **WHEN** 指定设备不在已知设备列表中
- **THEN** 停止且不创建目录

### Requirement: 方向选择
工具 SHALL 支持 sendonly、receiveonly、sendreceive 三种模式，后续传输由 Syncthing 独立执行。

#### Scenario: 服务端下发
- **WHEN** 同一目录在 VPS 设置 sendonly，在客户端设置 receiveonly，设备已连接
- **THEN** 服务端新增文件同步到客户端，客户端本地新增文件不回传

#### Scenario: 双向同步
- **WHEN** 互联双方将同一目录设置为 sendreceive，各自新增不同文件
- **THEN** 同步完成后双方都能看到这两个文件
