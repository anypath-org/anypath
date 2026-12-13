## Why
按键重映射已经是独立插件，却只能在设置中打开。侧栏的固定位置分割线在插件增减时失去分组意义。

## What Changes
- 固定核心入口、设置齿轮和可独立滚动的插件区域。用户可以拖动插件调整顺序。
- Windows 快捷键插件使用独立页面，沿用当前映射和权限。
- 为无需常驻入口的 v2 插件提供可选侧栏声明。

## Capabilities
### New Capabilities
无。
### Modified Capabilities
- workspace-ui：增加分组侧栏、排序和插件入口规则。

## Impact
桌面客户端和 Web、SDK、导航与插件文档。保持既有签名、服务端 API 和原生命令。
