## 1. 设备程序

- [x] 1.1 先在 `cmd/agent/plugin_test.go` 写测试（`plugin update` 更新到最高版本并删除旧版本程序；已是最新；增加权限时询问、回答否不更新、`-y` 更新；其他发布者的更高版本不算更新；从文件安装且市场没有的只提示；`plugin auto on|off` 保存与 `plugin list` 显示；自动更新一轮只更新无需确认的插件、关闭时不检查），确认失败
- [x] 1.2 在 `cmd/agent/plugin.go` 实现 `update` 与 `auto`，抽出安装与更新共用的替换逻辑；在 `cmd/agent/device.go` 的 `run` 中启动定期检查。验收：1.1 通过，`go test ./...`、`go vet ./...`

## 2. 文档与验收

- [x] 2.1 更新 `docs/platform.md` 与用法说明。验收：`npm run check`、`npm run spec:check`
- [ ] 2.2 换上新的 `anypath-agent` 给服务器用户 `anypath-share`，开启自动更新并重启常驻服务，确认日志与 `plugin list`

## 记录

- 2026-12-19：1.1–2.1 完成。新测试先因 `autoFirst`、`autoEvery`、`autoUpdates` 未定义而编译失败，实现后通过。整体检查中 `TestPluginNetwork` 偶发超时（负载下约 1/4），关掉旧版本删除后仍会出现，改动前 8 次未出现；原因是 `watchInstalled` 只比较修改时间，安装与改代理两次写入落在同一时钟跳内时漏掉第二次，改为比较内容后负载下连续 10 次通过。`go test ./...`、`go vet ./...`、`npm run check`、`npm run spec:check` 通过。`go test -race ./cmd/agent` 报告的 `watchEvery` 竞争是测试夹具原有问题（改动前同样 2 处），未处理。
