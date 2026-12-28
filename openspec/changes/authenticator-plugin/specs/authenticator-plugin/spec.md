# authenticator-plugin Specification

## Purpose

在用户的电脑和手机上生成两步验证码，密钥只以加密形式保存和同步。

## ADDED Requirements

### Requirement: 添加账号
插件 SHALL 支持识别二维码、粘贴链接和手动输入密钥，并能导入 Google 身份验证器导出的二维码。

#### Scenario: 识别二维码
- **WHEN** 用户选择、粘贴或拍摄网站给出的二维码
- **THEN** 添加该账号并显示验证码

#### Scenario: 分成多张的导出
- **WHEN** Google 身份验证器的导出分成几张二维码
- **THEN** 说明还差几张，用户可以接着识别

#### Scenario: 重复添加
- **WHEN** 添加的账号已经存在
- **THEN** 不重复添加并说明

#### Scenario: 内容无效
- **WHEN** 链接或密钥无效
- **THEN** 说明原因，不保存

### Requirement: 从其他验证器导入
插件 SHALL 能从文件或粘贴的内容导入每行一个 `otpauth://` 链接的文本，以及 Chrome 扩展 Authenticator 不加密的 JSON。保存之前 SHALL 列出账号供用户核对。

#### Scenario: 核对后导入
- **WHEN** 用户选择或粘贴了可以识别的内容
- **THEN** 列出将添加、已有和不能导入的账号，不能导入的写明原因；用户确认后只添加本机没有的

#### Scenario: 加密的文件
- **WHEN** 用户选择了其他验证器加密的导出，或 AnyPath 的加密备份
- **THEN** 不导入，说明应改用不加密的导出，或改用备份恢复

#### Scenario: 复制为通用文本
- **WHEN** 用户要把账号转到别的验证器
- **THEN** 说明内容没有加密之后，复制每行一个的链接

### Requirement: 验证码
插件 SHALL 按 RFC 6238 和 RFC 4226 生成验证码，断网时同样可用。

#### Scenario: 复制
- **WHEN** 用户点一个账号
- **THEN** 复制当前验证码并提示

#### Scenario: 快要更换
- **WHEN** 当前验证码剩余不到 5 秒
- **THEN** 倒计时以醒目颜色显示

#### Scenario: 按次数的验证码
- **WHEN** 用户点按次数生成的账号
- **THEN** 计数加一并保存后才显示新码

### Requirement: 管理
用户 SHALL 能搜索、改名、排序和删除账号。删除前 SHALL 确认并提醒先在网站上关闭两步验证。

#### Scenario: 删除
- **WHEN** 用户确认删除
- **THEN** 密钥从本机清除，同步开启时其他设备也删除

#### Scenario: 转到别的验证器
- **WHEN** 用户要在别的验证器里使用某个账号
- **THEN** 提醒不要给别人看之后，给出该账号的链接

### Requirement: 可选的加密同步
同步 SHALL 默认关闭。开启后 SHALL 用账号同步密钥加密再上传。

#### Scenario: 没有开启
- **WHEN** 用户没有开启同步
- **THEN** 不向空间服务器写入任何内容

#### Scenario: 开启时的提醒
- **WHEN** 用户开启同步
- **THEN** 提醒抄下同步密钥、另外保存网站给的恢复码，AnyPath 账号自己的验证码不要只放在这里

#### Scenario: 两台设备
- **WHEN** 两台设备各自添加了账号并都开启同步
- **THEN** 两台都有全部账号，之后的修改互相可见

#### Scenario: 离线修改
- **WHEN** 断网时修改
- **THEN** 本机立即生效，恢复连接后同步

#### Scenario: 密钥换过
- **WHEN** 另一台设备更换了同步密钥
- **THEN** 本机的验证码照常显示，提示输入新密钥，输入后合并

#### Scenario: 服务器数据被清空
- **WHEN** 服务器上的同步数据被清空
- **THEN** 本机内容不变，说明情况，由用户决定是否重新上传

### Requirement: 加密备份
用户 SHALL 能把全部账号导出为用密码加密的文件，并从中恢复。

#### Scenario: 恢复
- **WHEN** 用户选择备份并输入正确的密码
- **THEN** 加入本机没有的账号，已有的不变
