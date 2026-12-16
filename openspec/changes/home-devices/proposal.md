## Why

首页只有一句「在插件中心选择要使用的功能」和一个按钮，几乎是空的；设备列表单独占一个侧栏入口；侧栏顶部的「快速前往」和 Ctrl/⌘+K 在只有几个页面时用处很小。用户要求去掉快速前往，把首页和我的设备合成一页。

## What Changes

- **BREAKING** 去掉快速前往：侧栏按钮、Ctrl/⌘+K 快捷键、命令面板和设置页里的说明。切换外观和切换空间仍在设置页。
- 侧栏不再有「我的设备」，首页标题由「空间概览」改为「首页」。
- 首页上半部分是「我的设备」：每台设备一张卡片，显示名称、系统、是否本机、在线状态、到该设备的连接方式（直连、组网中继、经服务器转发）和它提供的服务；离线设备显示最后在线时间；移除设备收进卡片的菜单。本机的设备网络状态显示在标题旁，加入失败或被移除时可重新加入。
- 首页下半部分是「功能」：当前空间已启用且适用于本平台的插件各一张卡片，点击打开；最后一张去插件中心。不显示侧栏入口的页面也在这里，取代原来只能靠快速前往打开的方式。

## Capabilities

### Modified Capabilities

- `workspace-ui`：导航去掉快捷导航和设备入口，新增首页整合设备与功能的要求。本变更的「个人空间导航」以未归档的 `retire-plugins` 版本为基础，须在其之后归档。

## Impact

- `web/src/main.tsx`、`navigation.tsx`、`overview.tsx`、`sidebar.tsx`、`platform/modules.ts`、`platform/official.tsx`、`platform/devices.tsx`、`style.css`
- 测试：`web/smoke.mjs`、`web/platform.test.mjs`、`web/accounts.test.mjs`、`web/onboarding.test.mjs`、`web/update-source.test.mjs`
- 文档：`docs/setup.md`、`docs/platform.md`
- 不改服务端和原生层；设备接口已返回最后在线时间。发布需要新客户端。
