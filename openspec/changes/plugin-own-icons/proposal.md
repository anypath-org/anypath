## Why

图标画在客户端里，插件只写名字。「云资源」要换一个不与网盘重复的图标时，不得不先发一版客户端（2026-12-26）。用户决定让插件自带图标，以后换图标只更新插件。

## What Changes

- 清单的 `icon` 除内置名称外，还可以是一段 SVG 路径数据，由客户端按内置图标的样式来画。
- 市场网站同样显示。

## 不在本变更内

- 图片、完整 SVG、多色或填充图标；更换现有插件的图标。
- 让旧客户端接受不认识的图标。

## Capabilities

### Modified Capabilities

- `plugin-views`：插件的图标。

## Impact

`web/src/platform/sdk.ts`、`modules.ts`，三个仓库里的 SDK 副本，`website/build.mjs`，`docs/platform.md`。设备程序不检查图标，不用改。随客户端 1.0.11-beta.16 发布。
