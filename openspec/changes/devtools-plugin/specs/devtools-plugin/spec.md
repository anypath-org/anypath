# Spec Delta

## Purpose

在本机处理 JSON、时间戳、编码、正则和二维码，不把内容发到任何地方。

## ADDED Requirements

### Requirement: 只在本机处理
插件 SHALL 不发出网络请求，也 SHALL NOT 保存用户输入的内容；只保存上次使用的工具和选项。

#### Scenario: 重新打开
- **WHEN** 用户输入内容后关闭并重新打开插件
- **THEN** 回到上次的工具，输入框为空

### Requirement: JSON 格式化
插件 SHALL 能格式化、压缩和按键排序，数字与字符串 SHALL 保持原文。内容有误时 SHALL 指出行列。

#### Scenario: 大整数
- **WHEN** 输入含 `12345678901234567890`
- **THEN** 输出中该数字一位不变

#### Scenario: 语法错误
- **WHEN** 第 3 行多了一个逗号
- **THEN** 指出第 3 行及出错的列

### Requirement: 时间换算
插件 SHALL 识别秒、毫秒、微秒、纳秒时间戳和常见日期写法，并 SHALL 给出所选时区的时间、UTC、ISO 8601 和各单位的时间戳。

#### Scenario: 毫秒时间戳
- **WHEN** 输入 `1700000000000`
- **THEN** 识别为毫秒，UTC 时间为 2023-11-14 22:13:20

### Requirement: 编码转换
插件 SHALL 支持 Base64、网址、HTML、Unicode 转义和十六进制的编码与解码，读取 JWT 的内容，并计算 MD5、SHA-1、SHA-256、SHA-512。解码结果不是文字时 SHALL 说明，不显示乱码。读取 JWT 时 SHALL 说明没有验证签名。

#### Scenario: 解码出的不是文字
- **WHEN** 把一段图片的 Base64 解码
- **THEN** 说明内容不是文字，并给出十六进制

### Requirement: 正则测试不卡死
插件 SHALL 高亮匹配、列出分组并预览替换，结果与浏览器的正则一致。回溯过多时 SHALL 停止并说明，窗口保持可用。

#### Scenario: 灾难性回溯
- **WHEN** 用 `^(a+)+$` 匹配三十多个 a 加一个 b
- **THEN** 很快显示已停止，窗口可以继续操作

### Requirement: 二维码
插件 SHALL 由文字生成二维码，并能在用户确认后读取图片或拍摄的二维码。内容放不下时 SHALL 说明上限。

#### Scenario: 中文内容
- **WHEN** 输入中文生成二维码
- **THEN** 常用扫码程序读出的内容相同
