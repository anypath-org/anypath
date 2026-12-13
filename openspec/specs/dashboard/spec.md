# AI 数据看板

## Purpose

允许外部 AI 按数据集写入结构灵活的记录，并让管理员在设备离线时仍能通过统一看板浏览近期导入的内容及其来源。

## Requirements

### Requirement: 追加数据
POST /api/records/{dataset} SHALL 使用 WRITE_KEY 认证，接收非空 JSON 对象，读取上限为 1 MiB，数据集名最多 128 字节。

#### Scenario: 重复导入
- **WHEN** 写入端连续两次提交相同的合法记录
- **THEN** 两次均返回 201，数据库新增两条记录

#### Scenario: 无权写入
- **WHEN** 调用者未提供正确的写入密钥
- **THEN** 返回 401

#### Scenario: 空对象
- **WHEN** 已授权写入端提交空对象
- **THEN** 返回 400

### Requirement: 最近记录
看板 SHALL 以卡片展示 GET /api/records 返回的跨数据集记录，包含数据集名、时间和字段值。

#### Scenario: 记录超过显示上限
- **WHEN** 两个数据集共有 101 条记录
- **THEN** 按记录 ID 降序显示最近 100 条
