## Context
版本号、发布脚本、客户端更新校验、服务端推送和下载站路径规则都只接受 `X.Y.Z`。更新来源只有官方、自托管和禁用三种，清单固定在 `/updates/windows/`。长期取舍见 [0007 正式与测试发行渠道](../../../docs/decisions/0007-release-channels.md)。

## Goals / Non-Goals
**Goals:** 两条渠道共用同一签名密钥、发行域名和构建流程；已安装旧客户端的行为不变。

**Non-Goals:** 不引入第三方语义化版本库，不改变正式渠道的路径和固定下载地址。

## Decisions

### 版本解析
`X.Y.Z(-beta.N)?` 在 Rust、Go、Node.js 与 Python 中各自用同一个正则解析，比较键为 `(X, Y, Z, N 或 ∞)`。只有一种后缀，自行实现比引入依赖更易审查。Tauri 更新组件内部的语义化比较与此一致。

`scripts/version.mjs` 校验格式并写入 `bundle.android.versionCode` 与 `bundle.macOS.bundleVersion`。测试版的 N 限定为 1–98，99 留给正式版。

dpkg 把 `-` 之后视为修订号，`1.0.9-beta.1` 会高于 `1.0.9`。Linux 打包脚本在测试版时把 DEB 控制文件的版本改写为 `1.0.9~beta.1`，文件名保持 `AnyPath-1.0.9-beta.1-Linux-<架构>.deb`。该问题由 6.1 试打包发现。

### 渠道目录与清单
| 渠道 | 清单与安装包 | 订阅 | 允许的清单版本 |
| --- | --- | --- | --- |
| 正式 | `/updates/windows/` | `/ws/releases` | `X.Y.Z` |
| 测试 | `/updates/windows-beta/` | `/ws/releases/beta` | `X.Y.Z` 或 `X.Y.Z-beta.N` |

清单中的 `url` 必须位于本渠道目录。正式版发布到测试渠道时复制同一安装包和 `.sig`，用测试目录地址重新生成清单。签名中的版本绑定不含目录，可直接复用。

订阅改为独立路径而不是查询参数，因为现有规范要求拒绝带 `channel` 参数的请求，旧客户端也不会访问新路径。

### 客户端
`Source` 增加 `Beta {}`，解析时沿用官方配置的源站和公钥，仅替换目录与订阅路径。`Feed` 记录渠道，`package()`、`manifest()`、`socket()` 和清单校验据此取值。旧版客户端读到 `beta` 配置会报配置损坏，仅在降级安装时出现，可重新选择来源恢复。

设置页增加「测试版」选项和不降级提示。非 Windows x64 的设置页提前返回，只显示版本与手动升级说明，依据注入的 `__ANYPATH_OS__` 与 `__ANYPATH_ARCH__`，旧环境没有注入时保持原行为。

插件兼容判断先去掉 `-beta.N`，再与插件的版本范围比较。

### 服务端
`hub` 的订阅者按 `private`、`stable`、`beta` 区分，每个公开渠道保存最近有效版本。正式清单拒绝测试版号。`WINDOWS_BETA_MANIFEST` 未设置时测试订阅只收到心跳。

### 发布
`scripts/release-version.mjs` 提供解析、比较和渠道判断，供发布脚本调用，替换 `sort -V`（它把 `1.0.9` 排在 `1.0.9-beta.1` 之前）。

`windows-publish.sh` 按版本选择目标目录。正式版先完成正式渠道，再在高于测试清单时更新测试渠道。`verify-channel.mjs` 校验对应渠道，正式版另核对测试渠道是否指向同一安装包。

下载站版本目录允许后缀。测试版发布切换 `clients/beta`，正式版切换 `clients/current`，并在不低于测试版时把 `clients/beta` 也指向正式版。`release.yml` 对测试版加 `--prerelease --latest=false`。

官网读取可选的 `beta.json`，测试版高于正式版时渲染独立的测试版下载区，不参与系统推荐。

## Risks / Trade-offs
- [打包器对预发布版本号的处理未知] → 实现后用测试版号试打全平台包，检查 NSIS、DMG、DEB、AppImage、APK 的文件名和内部版本，不发布。
- [正式版从同一提交重新构建，与测试包不是同一文件] → 发布正式版前比较两版解包内容，除版本号外应一致。
- [Android versionCode 方案变化] → 新编号大于既有编号，可覆盖安装；N 上限 98 由版本校验保证。
- [测试渠道用户无法回到较低的正式版] → 设置页明确提示，需要时卸载重装正式版。

## Migration Plan
1. 发布包含测试渠道选项的正式版 1.0.9，同时进入两条渠道，测试清单初始指向 1.0.9。
2. 服务端增加测试清单挂载和环境变量，重新部署；Nginx 增加测试目录、订阅和 `clients/beta` 路径，先 `nginx -t` 再重载。
3. 回退：恢复 Nginx 配置和服务端镜像即可关闭测试渠道，正式渠道不受影响。
