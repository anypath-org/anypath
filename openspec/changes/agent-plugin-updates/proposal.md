## Why

服务器上的 `anypath-agent` 装了原生插件（如「文件」）后不会更新，只能手动重新执行 `plugin install`。用户希望服务器上的插件和桌面一样可以自动更新。

## What Changes

- 新增 `anypath-agent plugin update [-y] [标识…]`：从官方插件市场为已安装插件找同一签名发布者、本机平台可运行的最高版本并更新；不带标识时检查全部。已是最新、市场中没有（如从文件安装）时只提示。
- 新版本改了名称、增加权限、改为需要联网或增加服务时需逐个确认（终端提示 y/N，`-y` 全部接受），与桌面「名称、视图改变或要求未授权权限时需逐个确认」一致。服务名冲突的不更新。
- 新增 `anypath-agent plugin auto [on|off]`：查看或开关自动更新，保存在设备数据目录 `plugins/settings.json`，默认关闭（与桌面默认一致）。
- `anypath-agent run` 在自动更新开启时，启动 1 分钟后检查一次，之后每 6 小时一次；只更新无需确认的插件，需要确认的记入日志。更新后运行中的插件程序自动换成新版本，旧版本程序文件删除。市场不可达时记日志，下一轮重试。
- `plugin list` 末尾显示自动更新状态。
- 修复 `anypath-agent run` 跟随安装列表的方式：原先只比较 `installed.json` 的修改时间，两次写入落在文件系统时钟的同一跳内时会漏掉第二次变化（如安装后立刻改代理）；改为比较文件内容。

不改变的：安装校验规则（签名、摘要、平台）、`plugin install` 的行为、桌面端插件中心、`anypath-agent` 程序本身的更新方式。

## Capabilities

### Modified Capabilities

- `native-plugins`：新增「无界面服务器更新插件」要求。

## Impact

- 设备程序：`cmd/agent/plugin.go`、`cmd/agent/device.go`（`run` 启动自动更新），测试 `cmd/agent/plugin_test.go`
- 文档：`docs/platform.md`
- 只涉及设备程序，与空间无关，不涉及 0012 差异表。服务器需换用新编译的 `anypath-agent`。
