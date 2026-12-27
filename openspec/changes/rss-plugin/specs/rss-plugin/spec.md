# Spec Delta

## Purpose

订阅网站更新并阅读，已读和收藏在账号的设备间一致。

## ADDED Requirements

### Requirement: 添加订阅
插件 SHALL 接受订阅地址或网站地址；网站地址 SHALL 自动查找其订阅源，有多个时由用户选择。SHALL 支持 RSS、Atom 和 JSON Feed，以及非 UTF-8 编码。

#### Scenario: 输入网站首页
- **WHEN** 用户输入一个声明了订阅源的网站
- **THEN** 找到订阅源并添加，名称取自订阅源

#### Scenario: 找不到
- **WHEN** 网站没有订阅源
- **THEN** 说明没有找到，不添加

### Requirement: 同步订阅、已读和收藏
订阅、分组、已读和收藏 SHALL 在同账号设备间同步。两台设备同时修改时 SHALL 都保留。

#### Scenario: 换一台设备
- **WHEN** 在电脑上读了一篇文章
- **THEN** 手机上该文章显示为已读

#### Scenario: 断网
- **WHEN** 连不上空间时标记已读
- **THEN** 本次显示为已读，恢复连接后补上

### Requirement: 在手机和浏览器上阅读
没有本机程序的设备 SHALL 经账号内在线且安装了本插件的电脑或服务器读取。没有这样的设备时 SHALL 说明需要什么。

#### Scenario: 电脑都不在线
- **WHEN** 手机打开插件而没有可用的电脑
- **THEN** 说明需要一台在线并安装了本插件的电脑或服务器

### Requirement: 限制其他设备的抓取
来自其他设备的请求 SHALL 只能抓取公网地址；指向本机或局域网的 SHALL 拒绝，除非该地址已由这台电脑的界面使用。

#### Scenario: 指向路由器
- **WHEN** 其他设备要求抓取 `http://192.168.1.1/`
- **THEN** 拒绝，不发出请求

### Requirement: 正文安全
正文 SHALL 只保留文字、链接、图片、列表、表格和代码等内容元素，SHALL NOT 执行其中的脚本或样式。

#### Scenario: 文章夹带脚本
- **WHEN** 正文含 `<script>` 或 `onerror`
- **THEN** 不执行，其余内容正常显示

### Requirement: 导入和导出
插件 SHALL 能导入和导出 OPML，保留分组。

#### Scenario: 重复导入
- **WHEN** 导入的地址已经订阅
- **THEN** 不重复添加

### Requirement: 发现订阅源
插件 SHALL 内置按主题分类的订阅源目录，显示介绍、更新频率和是否有全文，可预览最近的文章并一键订阅。搜索 SHALL 先查内置目录；只有用户点击时 SHALL 才把搜索的文字发给 Feedly。

#### Scenario: 第一次打开
- **WHEN** 还没有任何订阅
- **THEN** 直接显示「发现」

#### Scenario: 预览
- **WHEN** 用户预览一个订阅源
- **THEN** 在列表旁边显示最近的文章和更新频率，不加入订阅；窄屏上单独一页，可以返回列表

#### Scenario: 浏览目录
- **WHEN** 用户向下滚动目录
- **THEN** 搜索框和分类一直可见，中文和外文分开列出

#### Scenario: 目录里没有
- **WHEN** 搜索的内容不在目录里
- **THEN** 可以改在 Feedly 搜索，Feedly 不可用时说明原因，目录照常可用

### Requirement: 点击空白处关闭弹窗
点击弹窗外的空白处 SHALL 关闭弹窗。用户已在弹窗里填写或改动内容时 SHALL 保持打开，避免误点丢失。

#### Scenario: 没有填写
- **WHEN** 用户打开「添加订阅」后没有填写就点击弹窗外
- **THEN** 弹窗关闭

#### Scenario: 已填写
- **WHEN** 用户在「添加订阅」里输入了地址后点击弹窗外
- **THEN** 弹窗保持打开，内容不变
