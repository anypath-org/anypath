## 决定

**签名用现有 Tauri 更新密钥。** 桌面安装包里本来就带着 `anypath-agent`，它已随应用内更新、由同一把密钥签名替换；单独发布的设备程序是同一个程序，用同一把密钥不扩大信任面，也不增加需要保管的密钥。公钥在构建时固定在程序里（与 `tauri.windows.conf.json` 的 `plugins.updater.pubkey` 相同，测试核对两者一致）。设备程序自己实现 minisign 校验（Ed25519，支持预哈希 `ED` 与旧式 `Ed`，校验全局签名与可信注释），并要求可信注释中的 `version:` 与清单版本一致，防止旧版签名被拿来降级或冒充。

**清单与目录。** 每个架构一个清单 `agent-linux-<arch>.json`：`{version, url, signature, size, sha256}`，放在现有渠道目录（正式 `/updates/windows/`，测试 `/updates/windows-beta/`，目录名沿用历史）。程序文件名 `anypath-agent-X.Y.Z-linux-x64`、`-linux-arm64`。设备程序只接受清单所在源下的 `url`，避免清单把下载引向别处。设备程序不进 `latest.json`：它与桌面七个平台的版本合并规则无关，混入会让桌面合并清单迟迟不能生成。

**何时可以更新自己。** 仅 Linux x64/arm64。程序路径（解析符号链接后）不在 `/usr`、`/bin`、`/sbin`、`/lib`、`/opt`、`/snap` 下，且不在 AppImage 中（`APPIMAGE`/`APPDIR` 未设置），且所在目录当前用户可写。否则说明「由安装包更新」并跳过。这样 DEB 安装的 `/usr/bin/anypath-agent` 即使以 root 运行也不会被改，dpkg 记录保持一致。

**渠道。** 版本含 `-beta.` 的跟测试渠道，否则跟正式渠道。只升不降：渠道版本不高于当前版本时不动。`dev` 构建不参与自动更新；手动 `update -channel` 可把开发构建换成正式发布的程序。

**替换与重启。** 下载到程序同目录的临时文件，核对大小、SHA-256 与签名后 `chmod 755` 并改名覆盖。`run` 中自动更新成功后取消上下文、停止插件与组网，再以 `syscall.Exec` 运行新程序、参数不变。进程号不变，systemd 的 `Restart=on-failure` 不受影响；若 exec 失败，以非零退出码结束，由 systemd 重启到新程序。

**频率。** 与插件自动更新相同：启动 1 分钟后一次，之后每 6 小时。网络错误只记日志，下一轮重试。

**发布流程。** `scripts/agent-release.sh` 在签名机运行：要求工作区干净，从当前提交用 `CGO_ENABLED=0 -trimpath -ldflags "-s -w -X main.version=X.Y.Z"` 交叉编译两个架构，`tauri signer sign --app-version` 签名，`agent-release.mjs` 校验签名与版本并写清单，随后按渠道规则发布并从公网读回核对。属于「打包即推送」：产物验证通过即推送到版本对应渠道。

## 风险

- 更新密钥泄露的影响面与现有桌面更新相同。
- 自动更新在服务器上无人值守地替换程序；默认关闭，由管理员显式开启。
