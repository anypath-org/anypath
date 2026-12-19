## ADDED Requirements

### Requirement: 设备程序自动更新
单独安装在 Linux 服务器上的 `anypath-agent` SHALL 能从与其版本对应的更新渠道更新自己，并提供默认关闭的自动更新开关。新程序 MUST 带有应用内更新密钥的有效签名，且签名绑定的版本与清单一致，否则不替换。只升不降。程序位于系统目录、AppImage 中或所在目录不可写时 MUST NOT 替换自己。自动更新开启时，`anypath-agent run` SHALL 定期检查，更新后以新程序重启。

#### Scenario: 手动更新
- **WHEN** 管理员运行 `anypath-agent update`，渠道中有更高版本
- **THEN** 新程序经签名、版本与摘要校验后替换当前程序，终端显示新版本

#### Scenario: 签名无效
- **WHEN** 下载的程序签名不符、签名绑定的版本与清单不同或摘要不符
- **THEN** 不替换，当前程序保持不变并报错

#### Scenario: 由安装包管理
- **WHEN** 设备程序位于 `/usr/bin`、AppImage 中或当前用户不可写的目录
- **THEN** 提示由安装包更新，不下载也不替换

#### Scenario: 自动更新
- **WHEN** 自动更新已开启，`anypath-agent run` 运行中渠道发布了更高版本
- **THEN** 下一次检查时更新并记入日志，插件与组网停止后以新程序重启

#### Scenario: 默认关闭
- **WHEN** 管理员未开启自动更新
- **THEN** `anypath-agent run` 不检查设备程序更新
