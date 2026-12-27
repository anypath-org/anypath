## Why

用户希望在 AnyPath 里订阅网站更新，在一台设备上读过的，其他设备也显示已读（2026-12-27）。

## What Changes

- 新增官方原生插件「RSS 阅读」`org.anypath.business.rss`。程序在电脑或服务器上抓取，手机和浏览器经账号内在线的电脑阅读。
- 订阅：输入网站或订阅地址，自动找到订阅源；支持 RSS、Atom、JSON Feed，分组，导入和导出 OPML。
- 阅读：全部、未读、收藏和各订阅的列表，正文页，打开原文。
- 订阅、已读和收藏在账号内同步。

## 不在本变更内

- 抓取全文（只显示订阅源提供的内容）、新文章提醒、关键词过滤。
- 需要登录的订阅源、播客播放。
- 所有电脑都离线时在手机上阅读。

## Capabilities

### New Capabilities

- `rss-plugin`：订阅、阅读和跨设备同步已读。

### Modified Capabilities

（无）

## Impact

- plugins 仓库新增 `rss/`（界面）和 `rss-service/`（Go 程序）。主仓库和空间服务端不改；同步用已有的 `sync`，设备间访问用已有的 `services`，不涉及官方空间差异（0012）。
