## Why

用户希望在 AnyPath 里使用 PikPak 等网盘。只做 PikPak 的插件以后还要为每种网盘重做一遍；rclone（MIT 许可，Go 库）已经实现了各家接口，可以做成一个通用的「网盘」插件。用户已选定首批类型：PikPak、S3、SMB、WebDAV（2026-12-17）。

## What Changes

- 新增官方原生插件「网盘」`org.anypath.business.drives`。程序内置 rclone 1.76.1，只编入 PikPak、S3、SMB、WebDAV 四种类型。
- 在电脑上添加网盘：选类型、填账号、验证通过后保存。账号只存在这台电脑上，加密保存。可改名、改读写方式、改账号、移除。
- 浏览、预览、下载；读写网盘还能上传、新建文件夹、改名和删除。界面与「文件」一致，共用代码。
- 网盘只在添加它的电脑上使用。1.0.0、1.1.0 曾让同账号的其他设备经这台电脑浏览和下载，用户决定去掉（2026-12-18），1.2.0 起其他设备、手机和浏览器都不能访问。
- 清单声明 `network: true`，可在插件中心选择代理；每个网盘还能单独设为「不走代理」，SMB 始终直连。
- 服务器命令行：`anypath-agent plugin exec org.anypath.business.drives …`。
- 「文件」插件只做内部整理（界面代码可被复用），行为不变，不需要重新上架。

## 不在本变更内

- 自动下载和单向同步（第二版）、挂载成本地目录（第三版）、双向同步。
- 百度、阿里、夸克、115 等 rclone 官方不支持的网盘。
- PikPak 离线下载（磁力链接）。
- 从其他设备使用网盘。
- 未启用设备组网的空间：本机浏览文件也借用设备服务的通道，与「文件」相同；自动下载不受影响。

## Capabilities

### New Capabilities

- `drives-plugin`：网盘的添加与保管、浏览与传输、权限、代理。

### Modified Capabilities

（无）

## Impact

- 插件仓库：新增 `drives/`（界面、构建、测试）、`drives-service/`（Go 程序）；`files/` 的文案与服务名抽到 `product.js`；README、NOTICE（rclone 及其依赖的许可）
- 主仓库：`docs/platform.md`；不改客户端和服务端代码
- 依赖：`github.com/rclone/rclone`、`github.com/zalando/go-keyring`，只在插件程序内
- 需要 AnyPath 1.0.10-beta.27 及以上（代理选择）。上架需用户授权
