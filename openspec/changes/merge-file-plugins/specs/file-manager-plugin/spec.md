## ADDED Requirements

### Requirement: 文件插件合并
官方插件「文件」（`org.anypath.business.files` 2.0.0 起）SHALL 同时提供浏览账号内设备共享和设置本机共享：在有本机程序的电脑上发布 `files` 服务，并在设备列表下方的「本机」中显示「我共享的」，内容为共享文件夹的添加、修改方式与停止共享；在 Android 和浏览器中只显示浏览部分。它 SHALL 替换「文件服务」`org.anypath.business.fileservice`。

#### Scenario: 电脑打开文件插件
- **WHEN** 桌面用户打开「文件」
- **THEN** 左侧列出账号内设备及其共享，下方「本机」中有「我共享的」，可添加共享文件夹

#### Scenario: Android 打开文件插件
- **WHEN** Android 用户打开「文件」
- **THEN** 只显示设备与共享浏览，没有「本机」

#### Scenario: 插件中心
- **WHEN** 用户在新客户端打开插件中心
- **THEN** 已安装和发现中只出现一个「文件」，侧栏只有一个入口
