# 远程媒体与文件

## Purpose

允许管理员在手机浏览器预览 Windows 下载目录内的兼容图片与音视频，按需读取媒体片段，并将文件另存到访问设备。

## Requirements

### Requirement: 限制文件访问
GET /api/file SHALL 仅提供下载目录内的合法普通文件，拒绝目录穿越和下载临时文件路径。

#### Scenario: 访问目录外文件
- **WHEN** path 包含上级路径段
- **THEN** 返回 404

### Requirement: 预览与另存
代理 SHALL 为 MP4、WebM、MP3、JPEG、PNG、GIF 和 WebP 设置相应媒体类型，支持浏览器按字节范围读取。

#### Scenario: 读取片段
- **WHEN** 请求一个长度超过 20 字节的视频并指定 Range 为 bytes=0-19
- **THEN** 返回 206 和前 20 字节

#### Scenario: 保存文件
- **WHEN** 请求含 save 参数或文件类型不在预览列表
- **THEN** 使用附件响应头和通用二进制类型返回
