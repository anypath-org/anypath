# plugin-platform Specification

## Purpose

TBD - created by archiving change plugin-index. Update Purpose after archive.

## Requirements

### Requirement: 目录只含简介
客户端 SHALL 接受只含简介的市场目录条目：清单中除代码外的内容、发布者指纹，以及签名包的地址、大小和 SHA-256。浏览市场和检查更新 MUST NOT 下载签名包。客户端 SHALL 继续接受内含完整签名包的条目。

#### Scenario: 打开插件中心
- **WHEN** 目录条目只含简介
- **THEN** 列表、详情、适用平台和可更新数量照常显示，没有下载任何签名包

#### Scenario: 旧格式的自建市场
- **WHEN** 目录条目是完整签名包，或两种混在一起
- **THEN** 都能显示和安装

### Requirement: 安装时下载并核对
安装或更新时客户端 SHALL 下载该插件的签名包，核对 SHA-256、签名，以及标识、版本和发布者与目录一致。任何一项不符 MUST NOT 安装。确认时显示的权限 SHALL 取自验证过的签名包。

#### Scenario: 安装
- **WHEN** 用户点「安装」
- **THEN** 按钮显示正在下载，完成后显示确认框

#### Scenario: 目录少写了权限
- **WHEN** 签名包申请的权限比目录里写的多
- **THEN** 确认框显示签名包中的全部权限；自动更新不安装它，留给用户确认

#### Scenario: 签名包与目录不符
- **WHEN** 下载的内容、标识、版本或发布者与目录不一致
- **THEN** 不安装，并说明原因

#### Scenario: 下载失败
- **WHEN** 签名包下载失败
- **THEN** 说明原因，已安装的版本保持不变，可以再试

### Requirement: 自动更新
自动更新 SHALL 只下载要更新的插件。一个插件下载失败 MUST NOT 影响其他插件更新。

#### Scenario: 部分失败
- **WHEN** 两个插件有更新，其中一个下载失败
- **THEN** 另一个更新成功，失败的仍列为可更新

### Requirement: 命令行安装
`anypath-agent plugin install` 和 `update` SHALL 支持只含简介的目录，并做同样的核对。

#### Scenario: 服务器上安装
- **WHEN** 目录条目只含简介
- **THEN** 下载并核对签名包后，按原有流程确认和安装
