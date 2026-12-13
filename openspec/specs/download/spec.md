# 下载任务

## Purpose

让手机通过 VPS 向常在线 Windows 设备发起下载，查看内存任务队列的进度，并在文件完整写入后通过本地文件页访问结果。

## Requirements

### Requirement: 手动下载与去重
代理 SHALL 从网盘索引解析 POST /api/download 的 path 参数，串行执行任务，提供状态和已写入字节数。

#### Scenario: 重复触发
- **WHEN** 管理员再次提交正在等待或下载的同一路径
- **THEN** 不新增重复任务

#### Scenario: 拒绝请求
- **WHEN** 路径不在索引中、目标文件已存在或新任务无法入队
- **THEN** 返回 409

### Requirement: 发布完整文件
代理 SHALL 先写临时文件，在进程成功且已知大小匹配后以硬链接发布文件，避免覆盖已有文件。

#### Scenario: 下载中断
- **WHEN** rclone 返回错误或已知大小不匹配
- **THEN** 任务标为失败，不发布不完整的目标文件

#### Scenario: 下载完成
- **WHEN** 文件成功发布
- **THEN** 任务标为完成，文件出现在本地列表中
