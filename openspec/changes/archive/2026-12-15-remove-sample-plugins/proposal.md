## Why
插件市场里的随手记、计数器和乘法计算器只是早期 SDK 演示，与 AnyPath 的下载、文件和同步主线无关，占据市场首行，让新用户误以为它们是核心功能。用户决定彻底移除这三个插件及其专用视图。

## What Changes
- 从内置目录 `web/src/platform/catalog.json`、示例清单和源码清单中删除 `org.anypath.notes`、`org.anypath.counter`、`org.anypath.multiply`。
- **BREAKING** 宿主不再支持 `note`、`counter`、`calculator` 三种 SDK v1 基础视图，签名包声明这些视图时拒绝安装。已安装的这类插件在加载时进入隔离区，原始配置与数据保留在 quarantine 中，不影响其他插件。
- 脚本视图的受限 WASM 计算（`anypath.calculate`）保留，`calculatorBytes` 校验仍用于脚本视图。
- README 删除「安装随手记写第一条笔记」的上手步骤及相关宣传语；`docs/platform.md` 删除三种视图说明，打包示例改用保留的示例清单。
- 官网插件市场（plugins、registry、website 仓库）同步下架，由发布流程单独处理。

## 范围外
- 不改变脚本视图、组合页面、记录与设备概况视图。
- 不迁移或导出已安装随手记中的笔记内容。

## Capabilities
### New Capabilities
- `plugin-views`：宿主接受的插件视图类型与内置市场内容。

## Impact
- `web/src/platform/sdk.ts`、`runtime.tsx`、`modules.ts`、`catalog.json`。
- `web/platform.test.mjs`、`web/script.test.mjs`、`web/compat.test.mjs`、`packages/sdk-js/test.mjs` 改用保留的视图。
- `examples/plugins/`、`scripts/source-files.txt`、`README.md`、`README.zh-CN.md`、`docs/platform.md`。
- 已安装这三个插件的用户升级后会在插件中心看不到它们，随手记中的本地笔记不再可见。
