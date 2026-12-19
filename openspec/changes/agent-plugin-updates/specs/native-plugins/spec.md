## ADDED Requirements

### Requirement: 无界面服务器更新插件
`anypath-agent` SHALL 提供更新已安装原生插件的子命令，只从官方插件市场选取与已安装版本同一签名发布者、本机平台可运行的更高版本，校验规则与安装相同。新版本改变名称、增加权限、改为需要联网或增加服务时 MUST 经确认才更新。`anypath-agent` SHALL 提供自动更新开关，默认关闭；开启后 `anypath-agent run` SHALL 定期检查并只自动更新无需确认的插件，运行中的插件程序换成新版本。

#### Scenario: 手动更新
- **WHEN** 管理员运行 `anypath-agent plugin update`，市场中有已安装插件的新版本
- **THEN** 新版本经签名与摘要校验后替换旧版本，运行中的 `anypath-agent run` 改用新版本，旧版本程序删除

#### Scenario: 已是最新
- **WHEN** 已安装的都是市场中的最高版本
- **THEN** 提示已是最新，安装列表不变

#### Scenario: 需要确认的更新
- **WHEN** 新版本增加了权限，管理员运行 `anypath-agent plugin update` 且不加 `-y`
- **THEN** 终端列出变化并询问，回答否则不更新

#### Scenario: 其他发布者的同名插件
- **WHEN** 市场中出现同一标识但签名发布者不同的更高版本
- **THEN** 不作为更新

#### Scenario: 自动更新
- **WHEN** 自动更新已开启，`anypath-agent run` 运行中市场发布了无需确认的新版本
- **THEN** 下一次检查时自动更新并记入日志；需要确认的更新只记入日志
