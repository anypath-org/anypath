# Spec Delta

## Purpose

在 AnyPath 里使用这台电脑的终端。

## ADDED Requirements

### Requirement: 会话
插件 SHALL 能同时打开多个终端会话，并让用户选择本机已有的 shell。会话 MUST 只能由本机界面操作，MUST NOT 提供给其他设备。

#### Scenario: 选择 shell
- **WHEN** 用户在 Windows 上打开新终端菜单
- **THEN** 列出已安装的 PowerShell、CMD、WSL 发行版和 Git Bash；macOS 上列出系统登记的 shell，默认用用户的登录 shell

#### Scenario: 离开页面
- **WHEN** 命令运行中，用户切到别的页面再回来
- **THEN** 命令没有中断，之前的输出、标签和分屏还在

#### Scenario: 重放
- **WHEN** 回来时重放的输出里含有终端查询
- **THEN** 不会有多余字符输入到程序

#### Scenario: 关闭
- **WHEN** 用户关闭正在运行命令的终端
- **THEN** 先确认；确认后命令和它的子进程结束

#### Scenario: shell 退出
- **WHEN** shell 正常退出
- **THEN** 该终端关闭；异常退出时保留输出并显示退出代码，可以重新打开

### Requirement: 输入和显示
终端 SHALL 正确显示中文和全屏程序，按键 MUST 按输入顺序到达程序。

#### Scenario: 连续输入
- **WHEN** 用户快速连续输入
- **THEN** 程序收到的内容与输入完全一致

#### Scenario: 大量输出
- **WHEN** 命令输出几十 MB
- **THEN** 界面仍能操作，最后的输出完整

#### Scenario: 复制粘贴
- **WHEN** Windows 上有选中内容时按 Ctrl+C
- **THEN** 复制；没有选中时向程序发送中断

#### Scenario: 调整大小
- **WHEN** 窗口或分屏大小改变
- **THEN** 程序得到新的行列数

#### Scenario: 链接
- **WHEN** 用户按住 Ctrl（macOS 为 Command）点击网址
- **THEN** 用系统浏览器打开，只接受 http 和 https

### Requirement: 分屏
插件 SHALL 支持左右和上下分屏，并可拖动调整大小。

#### Scenario: 分屏
- **WHEN** 用户把当前终端分屏
- **THEN** 新终端用同一种 shell，在能取得时从当前目录开始；关掉一个后另一个占满

### Requirement: 常用命令和启动目录
插件 SHALL 能保存常用命令和默认启动目录。

#### Scenario: 使用常用命令
- **WHEN** 用户点选常用命令
- **THEN** 按设置填入、填入并运行，或在指定目录的新标签里运行

#### Scenario: 目录不存在
- **WHEN** 启动目录已被删除
- **THEN** 提示目录不存在，不悄悄换到别处

### Requirement: 代理
插件 SHALL 让用户选择终端是否走代理，默认不走。

#### Scenario: 走代理
- **WHEN** 用户打开走代理的终端
- **THEN** 其中的程序得到 HTTP_PROXY 等变量，标签上有标记；没有代理地址时说明怎么填

#### Scenario: 不走代理
- **WHEN** 客户端开启了应用内代理，用户打开普通终端
- **THEN** 终端里没有客户端的代理变量，也没有插件的令牌

### Requirement: 提醒
用户没在看某个终端时，插件 SHALL 在长命令跑完或程序响铃时显示系统通知，可以关闭。

#### Scenario: 长命令跑完
- **WHEN** 运行超过设定时间的命令结束，用户在别的页面或主窗口已隐藏
- **THEN** 弹出一条通知，写明是哪个终端，不含输出内容

#### Scenario: 正在看
- **WHEN** 用户正看着这个终端
- **THEN** 不提醒

### Requirement: 配色
插件 SHALL 让用户从内置的几种配色中选择终端画面的颜色，默认跟随 AnyPath 的深浅色。配色只影响终端画面，不改变按钮和设置的外观。

#### Scenario: 选择配色
- **WHEN** 用户在设置里选一种配色并保存
- **THEN** 所有打开的终端立即换成这种配色，之后打开的终端也使用它

#### Scenario: 跟随 AnyPath
- **WHEN** 没有选过配色，AnyPath 切换深浅色
- **THEN** 终端的颜色随之改变

### Requirement: 首页
没有打开的终端时，插件 SHALL 显示首页，列出本机的 shell、已保存的服务器和 SSH 配置里的主机，由用户选择。插件 MUST NOT 自动打开终端。

#### Scenario: 打开插件
- **WHEN** 用户打开插件，没有正在运行的终端
- **THEN** 显示首页；键盘焦点在搜索框里，直接按回车打开默认终端

#### Scenario: 还有终端在运行
- **WHEN** 用户离开页面后回来，终端仍在运行
- **THEN** 回到离开时的标签；离开时在首页则仍显示首页

#### Scenario: 搜索
- **WHEN** 用户在首页输入文字
- **THEN** 只留下名称或地址匹配的服务器和本机终端，按回车打开第一个；都不匹配时说明没有找到

#### Scenario: 直接连接
- **WHEN** 用户输入没有保存过的「用户名@地址」（可带端口）并按回车
- **THEN** 在新标签连接，不保存到列表

#### Scenario: 服务器已经打开
- **WHEN** 用户点一台已打开的服务器
- **THEN** 转到它的标签，不再连接一次；要再开一个可从该行的「更多」里选

#### Scenario: 随时回首页
- **WHEN** 用户点标签栏的「首页」
- **THEN** 显示首页，已打开的终端继续运行

#### Scenario: 关闭最后一个终端
- **WHEN** 最后一个终端关闭
- **THEN** 回到首页

### Requirement: 状态栏
打开终端时，插件 SHALL 在底部显示当前终端的种类和行列数；远程终端显示地址、连接程序是否还在运行，以及保持会话的名称。插件 MUST NOT 把正在运行的连接程序说成已登录。

#### Scenario: 连接断开
- **WHEN** 当前远程终端的连接断开
- **THEN** 状态栏显示「已断开」，标签上的圆点变灰

### Requirement: 铺满窗口
客户端支持时，终端 SHALL 铺满侧栏以外的整个区域，标签栏与窗口按钮在同一行。首页的列表仍限制宽度并居中。

#### Scenario: 窗口很窄
- **WHEN** 一行放不下标签和窗口按钮
- **THEN** 标签栏移到窗口按钮下面一行，标签仍可见
