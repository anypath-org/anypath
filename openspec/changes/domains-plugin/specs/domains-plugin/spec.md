# Spec Delta

## Purpose

在电脑上查询域名能否注册、已注册域名的到期时间，并比较各注册商的价格。

## ADDED Requirements

### Requirement: 按名字查询多个后缀
插件 SHALL 接受一个名字，并对用户选择的每个后缀给出能否注册。用户 SHALL 能增减后缀，选择保存在本机。中文名字 SHALL 可以查询。

#### Scenario: 输入一个名字
- **WHEN** 用户输入 `anypath` 并查询
- **THEN** 每个所选后缀各有一行，结果先到先显示

#### Scenario: 输入完整域名或网址
- **WHEN** 用户输入 `https://www.example.com.cn/path`
- **THEN** 先列出 `example.com.cn`，再列出同名的所选后缀

#### Scenario: 一次查一批
- **WHEN** 用户输入用空格、逗号或换行分开的多个域名
- **THEN** 只查这些域名；其中没有写后缀的名字按所选后缀查询，合计最多 200 个

### Requirement: 不误报可注册
插件 SHALL 只在注册局明确回答未注册时显示“可注册”。连不上、限流、空应答或认不出的应答 SHALL 显示为没查到，并可重试。

#### Scenario: 网关返回 404 网页
- **WHEN** 查询地址返回的不是注册局格式的 404
- **THEN** 不显示为可注册

#### Scenario: 注册局断开连接
- **WHEN** WHOIS 服务器断开连接
- **THEN** 程序稍后重试，仍失败时显示没查到

#### Scenario: 保留词
- **WHEN** .cn 注册局回答该域名不能在线注册
- **THEN** 显示“不能直接注册”

### Requirement: 查准 .cn
插件 SHALL 经 CNNIC 的 WHOIS 查询 .cn 及其二级后缀，已注册的 SHALL 显示注册商、注册时间和到期时间。对同一 WHOIS 服务器的查询 SHALL 逐个进行。

#### Scenario: 已注册的 .cn
- **WHEN** 用户查询一个已注册的 .cn 域名
- **THEN** 显示已注册、注册商和到期时间

### Requirement: 比价
插件 SHALL 显示每个后缀的首年最低价和续费最低价及各自的注册商，并可查看全部注册商的注册、续费和转入价，按其中任一价格排序。SHALL 注明价格来源、更新时间，以及以注册商结算页为准。

#### Scenario: 续费贵得多
- **WHEN** 首年最低的注册商续费达到首年的两倍
- **THEN** 列表中标出其续费价

#### Scenario: 有优惠码
- **WHEN** 某注册商有优惠
- **THEN** 显示用券后的价格，点开后显示优惠码、截止时间、限量和新用户限制

#### Scenario: 价格读不到
- **WHEN** 价格服务不可用
- **THEN** 能否注册照常显示，价格处说明原因；有旧价格时显示旧价格和时间

### Requirement: 只发送必要内容
插件 SHALL 只把完整域名发给注册局，价格服务只收到后缀。打开的网址 SHALL 只来自价格数据中的注册商地址。

#### Scenario: 查询价格
- **WHEN** 用户查询 `anypath.cn`
- **THEN** 发给价格服务的只有 `cn`

### Requirement: 收藏
插件 SHALL 能收藏域名，保存在本机，并显示最近一次查到的状态和到期时间。

#### Scenario: 打开收藏
- **WHEN** 用户打开收藏页
- **THEN** 立即显示上次的结果，并在后台更新

#### Scenario: 更新失败
- **WHEN** 重新查询失败
- **THEN** 保留上次的结果和时间
