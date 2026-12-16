## Why

官方版按 [0008](../../../docs/decisions/0008-official-accounts.md) 已不提供免登录的本地空间，但「使用自建服务器」后面、非官方构建启动时和浏览器 `/?local=1` 仍会进入一个没有服务器、没有账号的本地空间。它对用户只是一个难以解释的中转页，在代码里是一组特例分支，也让原生插件和设备服务的设计多出「没有空间账号」的情况（见 `file-plugins`）。用户决定去掉这个概念。

## What Changes

- **BREAKING** 移除本地空间：客户端只有官方账号空间和自建服务器空间，每个空间都有服务器和账号。去掉「本地空间」「本地工具」「本地模式」入口与文案、浏览器 `/?local=1`、登录页的「本地空间」按钮。
- 「切换空间」（取代「使用自建服务器」「返回本地空间」）与非官方构建的起始页改为服务器列表：添加地址、打开已保存的服务器；官方构建在列表顶部提供「AnyPath 官方账号」。离开自建空间回到该列表。
- 已安装的插件、按键映射等在已登录空间离线时照常可用，原生客户端断网冷启动直接打开上次的空间。
- 本地空间里遗留的插件配置在首次进入一个空的空间时迁入，迁入后删除旧数据；官方构建已有的迁入官方账号空间的逻辑保留。
- 按键重映射在当前打开的空间生效，不再只限本地空间和官方账号空间。
- 开发、测试和冒烟改用测试空间（模拟或临时账号），README 的试用入口改为登录本地测试空间。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `workspace-ui`: 新增「空间类型」需求，规定只有官方账号空间和自建服务器空间、起始页、离线可用和旧数据迁入。

## Impact

- 客户端：`web/src/main.tsx`（`local` 分支、存储槽 `anypath.v1.local`、按键映射启用条件、顶栏「本地模式」）、`web/src/platform/transport.ts`（`localStart`）、`web/src/platform/local.tsx`（`LocalHome` 改为服务器列表页）、`web/src/platform/manager.tsx`、`web/src/platform/official.tsx`。
- 测试：`web/platform.test.mjs`、`script.test.mjs`、`webview.test.mjs`、`compat.test.mjs`、`onboarding.test.mjs`、`accounts.test.mjs`、`web/smoke.mjs` 中依赖 `/?local=1` 的用例改用模拟空间。
- 文档：README（中英文）、`docs/platform.md`、`docs/setup.md`、用户指南。
- 未归档变更中提到本地空间的需求（`open-platform`、`bundled-workspaces`、`workspace-onboarding`、`official-accounts`、`no-default-plugins`、`official-market-check`、`windows-signed-updates`、`retire-plugins`）在实施时逐一改写，见 design.md。
- `file-plugins` 依赖本变更：原生插件在任何空间运行，设备服务只在官方账号空间发布。
