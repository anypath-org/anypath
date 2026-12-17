## Why

文件功能现在分成两个插件：「文件管理」（网页插件，浏览别的设备）和「文件服务」（原生插件，共享本机文件夹）。用户在插件中心和侧栏看到两项，需要知道两者的关系才能用起来，觉得应该合并。拆分的原因是原生插件只能装在电脑上，而界面要在 Android 和浏览器上也能用；平台若允许原生插件在没有本机程序的平台上只装界面，就能合成一个插件，Android 不需要专属版本。

## What Changes

- **原生插件仅界面安装**：原生插件声明 `platforms` 时，列出的平台即使没有本机程序也能安装，只运行界面；本机程序在有程序的电脑上照常下载运行。未声明 `platforms` 的原生插件保持原规则（无程序即「不支持本机」）。界面通过 `anypath.ready` 返回的 `local` 得知本机程序是否可用，`anypath.local` 只在有程序时可用。安装提示中「可读写本机全部文件」只在本机有程序时出现。
- **原生插件可调用设备服务**：原生插件可以申请 `services` 权限，界面可调用它声明的服务（即它发布的同名服务），授权方式与网页插件相同。
- **插件替换**：清单新增 `replaces`（插件标识列表，同一发布者）。安装后，本空间中被替换的插件被移除，设备程序把被替换插件的私有数据目录交给新插件（新插件目录不存在时）；插件中心「发现」不再列出已被替换的插件，「已安装」中仍在的被替换插件提示改装新插件。设备程序先停被替换插件再启动新插件。`anypath-agent plugin install` 同样处理替换。
- **网页插件与原生插件互相升级时保留数据**：两者都是框架视图，升级时不再清空插件数据。
- **合并插件**：「文件管理」`org.anypath.business.files` 升到 2.0.0，改为原生插件，名称「文件」，`platforms` 覆盖全部平台，`replaces: ["org.anypath.business.fileservice"]`，带文件服务程序。左侧设备列表下方增加「本机共享」（仅本机有程序时），内容为原文件服务设置页（共享文件夹、回收站）。
- 文档：0011 增补「一个插件可同时发布和使用服务」；平台文档与插件仓库说明更新。

兼容：旧客户端和旧 `anypath-agent` 不认识 `replaces` 和原生插件的 `services` 权限，会跳过新包（插件中心显示「已跳过 1 个无效包」），继续使用旧的两个插件；注册表保留文件管理 1.1.1 与文件服务 1.0.2。`files` 服务接口不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `native-plugins`：新增「仅界面安装」「插件替换」「原生插件调用设备服务」要求。
- `file-manager-plugin`：新增「文件插件合并」要求。

## Impact

- 客户端：`web/src/platform/sdk.ts`、`market.tsx`、`catalog.ts`、`web/panel.tsx`、`web/bridge.ts`、`native.ts`；测试 `web/platform.test.mjs`、`web/services.test.mjs` 等
- 设备程序与服务器：`internal/plugins/verify.go`、`host.go`、`cmd/agent/plugin.go` 及其测试
- 插件仓库：`files/`（合并界面与构建）、`files-service/`（程序沿用，提示文字改用新标识）、`manifests/`、README
- 注册表仓库：新增文件 2.0.0 签名包（上架需用户另行授权）
- 文档：`docs/decisions/0011-plugin-boundary.md`、`docs/platform.md`、`docs/releasing.md`（若构建步骤变化）
- 需要新客户端（1.0.10-beta.26 起）
