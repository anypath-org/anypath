## Why
新版本只能直接发给全部用户，缺少先让少数用户试用的途径。macOS 等平台在设置页还会出现无权调用的「检查更新」按钮，点击后报 `check_updates not allowed by ACL`。

## What Changes
- 版本号支持 `X.Y.Z-beta.N` 测试版后缀，正式版保持 `X.Y.Z`。版本比较遵循语义化版本，`1.0.9-beta.2` 低于 `1.0.9`。
- Windows x64 更新来源增加「测试版」。测试渠道使用独立清单 `/updates/windows-beta/latest.json` 和订阅 `/ws/releases/beta`，内容为最新测试版与最新正式版中较新的一个。正式渠道只发布正式版。
- 服务端分别监视正式与测试清单，向两个订阅路径推送各自版本。仍拒绝带 `channel` 参数的旧订阅。
- 发布脚本按版本号区分渠道。正式版同时进入测试渠道。版本递增检查改用语义化比较。GitHub Release 将测试版标记为预发布。
- 下载站为测试版提供版本目录和 `clients/beta` 索引，官网在有更新的测试版时另列测试版下载。
- 插件兼容性按测试版对应的正式版本号判断。
- Android `versionCode` 和 macOS `CFBundleVersion` 由版本号显式生成，保证测试版和正式版顺序。
- 非 Windows x64 客户端在设置页只显示版本和手动升级说明，不再显示无效按钮。

## 范围外
- 不为 macOS、Linux、Android、Windows ARM64 增加应用内更新。
- 不提供 alpha、rc 等其他后缀，不为自托管来源增加测试渠道。
- 不从测试版自动降级到正式版。

## Capabilities
### New Capabilities
- `release-channels`：正式与测试渠道的版本格式、客户端选择、推送、发布及下载。

## Impact
- 客户端：`web/src-tauri` 更新来源、版本比较、版本配置；`web/src` 更新设置与插件兼容。
- 服务端：`cmd/server` 发布订阅；部署配置 `compose.nginx.yaml`、`deploy/anypath.nginx.conf` 和 infrastructure 下载站示例。
- 发行：`scripts/` 版本同步、打包检查、Windows 发布与验证、跨平台清单，`.github/workflows/release.yml`，`docs/releasing.md`。
- 官网 website 下载区，docs 软件更新说明。
- 平台：Windows x64 有完整的测试渠道；其他平台仅手动下载。已安装 1.0.8 及更早版本需先升级到包含该选项的正式版。
