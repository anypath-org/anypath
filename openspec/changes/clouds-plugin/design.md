## Context

原生插件由设备程序看护，常驻后台，能发系统通知、存系统钥匙串，适合保管云密钥和定时读取。空间服务端已有按账号、按插件保存的同步数据（0013），但内容是明文。

## Goals / Non-Goals

目标：一处看到两家云的服务器和费用；密钥不经过 AnyPath 服务器；同步由用户选择，服务器读不到内容。不做任何写操作，不做实时监控。

## Decisions

### 只调用查询接口

| 云 | 接口 | 需要的权限 |
| --- | --- | --- |
| 阿里云 ECS（2014-05-26） | DescribeRegions、DescribeInstances | `ecs:DescribeInstances` |
| 阿里云轻量（2020-06-01） | ListRegions、ListInstances | `swas-open:ListInstances` |
| 阿里云费用（2017-12-14） | QueryAccountBalance、QueryAccountBill | `bss:DescribeAcccount`（官方拼写）、`bss:QueryAccountBill` |
| 阿里云 ECS 监控 | DescribeInstanceMonitorData | `ecs:DescribeInstanceMonitorData` |
| 阿里云轻量监控 | DescribeMonitorData | `swas-open:DescribeMonitorData` |
| 阿里云云监控（2019-01-01） | DescribeMetricList | `cms:QueryMetricList`（官方动作名与接口名不同） |
| 谷歌 Monitoring v3 | timeSeries.list | Monitoring Viewer |
| 谷歌 Compute v1 | instances.aggregatedList、machineTypes.get | Compute Viewer |
| 谷歌 BigQuery v2 | datasets.list、tables.list、jobs.query、jobs.getQueryResults | BigQuery Job User、Data Viewer |

轻量服务器没有只读系统策略，只有完全权限，所以界面给出一段只含上述动作的自定义策略，不建议授予系统策略。谷歌的令牌只申请 `compute.readonly`、`cloud-platform.read-only` 和 `monitoring.read`（监控接口不接受前两个）。

谷歌云没有可用的费用查询接口，官方途径是把账单导出到 BigQuery。查询按量计费（每月 1 TiB 免费），所以每次设 2 GiB 扫描上限，自动查询 6 小时一次，手动刷新 10 分钟内不重复查询。

### 直接用 HTTP，不用官方 SDK

用到的接口只有十几个，SDK 依赖多、体积大。阿里云 V3 签名用官方文档的示例核对。地址写死，不跟随重定向；服务账号文件里的 `token_uri` 不使用、不保存。

### 费用口径

- 阿里云用账号账单的应付金额（`PretaxAmount`），谷歌用费用加抵扣（`cost + credits`）。
- 金额用百万分之一单位的整数累加，避免浮点误差。币种之间不相加、不换算。
- 分日按云厂商的时区：阿里云北京时间，谷歌云太平洋时间（与其账单月一致）。
- 与上月同期相比只算到最近一个有数据的整天；上月数据不完整时不比较。
- 账单会补记：天在 3 天内、月在次月 3 日前重新读取，之后用缓存。

### 负载只在打开时读取

- 两家的监控接口都有免费额度（谷歌每月 100 万条时间序列，阿里云云监控每月 100 万次），所以不在后台读取，只在打开一台服务器或切换时间范围时读，一分钟内用内存里的结果。不写入缓存文件。
- 1 小时、24 小时、7 天分别取 1 分钟、10 分钟、1 小时一个点（云监控没有 10 分钟，用 15 分钟）。
- CPU、网络和磁盘读写由云平台从外部测得，不需要在服务器上装东西。阿里云 ECS 用自己的 DescribeInstanceMonitorData，一次读全部，不占云监控额度。
- 内存和磁盘空间要服务器上有监控程序（谷歌 Ops Agent、阿里云云监控插件）；谷歌 E2 机型的内存例外。没有数据时说明原因，不画空图。
- 网络：阿里云有公网 IP 时显示公网流量，否则显示内网流量；谷歌云的指标不区分，显示全部。轻量服务器的磁盘读写只有次数，没有字节数。
- 每项单独读取，缺少某项权限时其余照常显示。

### 失败时保留旧结果

每个地域、每类产品是一个独立来源。某个来源失败时保留它上次的结果并注明时间；只对本次真正读到的数据判断提醒，所以断网或权限变化不会误报。

### 配置同步

- **密钥**：1.7.0 起用账号的同步密钥，由 AnyPath 客户端保管，各插件共用（[0014](../../../docs/decisions/0014-sync-key.md)、`sync-key`）。程序和页面都拿不到密钥，只能请客户端加密和解密。此前的版本自己生成密钥；升级后旧密钥作废，用本机配置以新密钥重新上传。
- **搬运**：程序拿不到空间会话。页面取得程序的配置，请客户端加密后经 `anypath.sync` 写入，读取时相反。代价是只在页面打开时同步。
- **合并**：每个账号、备注和设置各带版本号，较高的胜出，相同时按设备标识决定，两边结果一致。移除留下标记，旧数据不会让它复活。账号标识由密钥 ID 算出，两台电脑各自添加的同一账号合并后只有一个。
- **旧数据**：密文内有递增的序号，比本机见过的旧或为空时不采用，由用户决定。服务器仍可以一直不给新数据，这一点无法从本机发现，界面显示上次同步的时间。
- **「不走代理」不同步**：各台电脑的网络不同。

服务器能看到的只有密文长度和修改时间。知道同步密钥并能登录账号的人可以解密，需要时在 AnyPath 设置里更换密钥。

## Risks / Trade-offs

- 真实账号的权限报错、账单口径只能由用户验收。
- 缓存含服务器 IP 和费用，明文存放在本机插件目录，权限仅限当前用户；不含密钥。
- 每台电脑各自提醒，同一件事可能在两台电脑上各弹一次。
