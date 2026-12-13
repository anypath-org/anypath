# 社区版发布

## 合并前

1. 修改根 package.json 的版本，执行 `npm run version:sync`，添加对应的 `docs/releases/vX.Y.Z.md`。检查变更和 `scripts/source-files.txt`。
2. 运行 `npm run check`、`npm run platform:test`、`npm run review` 和 `node scripts/community-release.test.mjs`。用隔离账号和模拟网盘测试。截图用 `node web/screenshots.mjs` 生成。
3. 主分支推送自动运行平台检查并构建 Web 和 Windows 设备程序。拉取请求和手动运行 verify 还覆盖多系统工具、桌面和 Android 构建。检查 Actions 日志，确认测试设备范围。

## 签名与分发

在可信发行机使用已审查的干净主分支，确保已安装[交叉构建依赖](setup.md)并沿用社区版密钥。私钥只保留在发行机。GitHub 仓库内的验签公钥仅用于验证。发布前保存现有清单和固定下载链接，检查版本严格递增。

```bash
npm run windows:build
npm run windows:publish
version=$(node -p 'require("./package.json").version')
node scripts/verify-channel.mjs "v$version"
```

旧域名和新域名均须提供同源安装包，确认两份清单除域名外一致、签名校验通过、两个社区订阅收到同一版本。检查个人版清单未变。切换异常时恢复旧清单和固定链接，保留版本化文件，已升级的用户需要更高版本修复。

核对 HEAD 对应本次构建，确认说明文件存在，再推送标签。

```bash
git tag "v$version"
git push origin "refs/tags/v$version"
```

标签工作流从官方更新站重新读取清单和安装包，拒绝跳转，核对版本、签名和 SHA-256 后发布到 GitHub Releases。下载失败可从对应标签重跑工作流。不要覆盖已有版本或移动标签。GitHub 发布和更新站相互独立，客户端不需要 GitHub 账号。

自行发行从 [平台指南](platform.md) 生成脱敏包并配置自己的域名和公钥。官方标签工作流只在上游仓库运行。
