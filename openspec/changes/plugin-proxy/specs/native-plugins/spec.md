## ADDED Requirements

### Requirement: 插件单独选择代理
原生插件清单 SHALL 可声明 `network: true`，表示其程序会访问互联网。对声明了它且在本机运行程序的插件，宿主 SHALL 提供「跟随 AnyPath」「走代理」「直连」三种选择，默认跟随。选择 SHALL 保存在本机、升级后保留，改动只重启该插件。设备程序 SHALL 以标准代理环境变量把结果交给插件程序，回环地址不经代理。选择「走代理」而没有可用地址时，插件 MUST NOT 启动或退回直连，并说明原因。

#### Scenario: 只有一个插件走代理
- **WHEN** 已保存代理地址、AnyPath 自身未使用代理，用户把某插件设为「走代理」
- **THEN** 只有该插件重启，其程序的代理环境变量为所存地址；AnyPath 和其他插件不变

#### Scenario: AnyPath 走代理而插件直连
- **WHEN** AnyPath 已使用代理，用户把某插件设为「直连」
- **THEN** 该插件的程序没有代理环境变量

#### Scenario: 跟随
- **WHEN** 插件为「跟随 AnyPath」
- **THEN** AnyPath 使用代理时程序得到同一地址，未使用时环境保持原样

#### Scenario: 没有代理地址
- **WHEN** 本机没有保存代理地址
- **THEN** 「走代理」不可选并提示到设置填写；此前已选「走代理」的插件停止并说明未设置代理地址

#### Scenario: 不联网的插件
- **WHEN** 插件未声明 `network`，或在本机只运行界面
- **THEN** 详情中不显示网络选项

#### Scenario: 服务器
- **WHEN** 管理员运行 `anypath-agent plugin network 标识 http://127.0.0.1:7890`
- **THEN** 运行中的 `anypath-agent run` 重启该插件，其程序得到该代理；`follow` 与 `direct` 同理，地址无效时拒绝且不改变原设置
