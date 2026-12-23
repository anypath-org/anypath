# Spec Delta

## ADDED Requirements

### Requirement: 压缩的页面
签名包 SHALL 可以用 gzip 存放网页视图和原生插件的页面。客户端和设备程序 MUST 在验证签名之后才展开，展开后的页面 MUST 遵守与未压缩页面相同的长度和内容限制。

#### Scenario: 大页面
- **WHEN** 作者为超过 256 KiB 的页面签名
- **THEN** 签名包以压缩形式携带页面，安装后显示的内容与原页面相同

#### Scenario: 无效的压缩内容
- **WHEN** 压缩内容损坏、展开后超长，或包里同时有未压缩的页面
- **THEN** 该包被拒绝，不影响目录中的其他插件

### Requirement: 键盘焦点
打开插件页面后，宿主 SHALL 把键盘焦点交给它。用户正在输入框或对话框中操作时 MUST NOT 移走焦点。

#### Scenario: 打开后直接输入
- **WHEN** 用户从侧栏打开终端插件
- **THEN** 不必先点一下就能在终端里打字
