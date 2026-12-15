## Why
应用内更新的清单和推送都是全平台共用一个版本号，某一端修好了也只能等七个平台一起发布。需要让每个平台可以单独发布，版本号仍只有一套。

## What Changes
- 官方更新源（正式与测试渠道）为每个平台提供独立的更新清单和版本推送，客户端只读取自己平台的那一份。
- 发布脚本可以只签名、发布和校验选定的平台；全部平台到达同一版本后才更新合并清单。
- 合并清单 `latest.json` 和原推送地址保留，供 1.0.10-beta.4 及更早的客户端和自建更新源使用，行为不变。
- 自建更新源（自定义来源）继续只用合并清单，自托管者无需改动。

## Impact
- 客户端：`web/src-tauri/update-source`、`web/src-tauri/src/updates`、`proxy.rs`。
- 服务器：`cmd/server/live.go`、`main.go`、`accounts.go` 的版本推送。
- 发布：`scripts/update-release.mjs`、`sign-updates.sh`、`publish-updates.sh`、`verify-channel.mjs`，下载站 Nginx，`docs/releasing.md`，`docs/decisions/0007`。
- 范围外：官网下载页、下载站 `clients/` 索引和 GitHub Release 仍按整版发布；单端发布的安装包先以直链提供。各端独立版本号不做。
