# Spec Delta

## ADDED Requirements

### Requirement: 插件自带图标
网页视图、组合页面和原生插件的 `icon` SHALL 可以是内置图标名称，或一段最多 2048 个字符的 SVG 路径数据。宿主 SHALL 用与内置图标相同的线条和颜色来画路径数据，MUST NOT 接受其他标记、地址、颜色或图片。

#### Scenario: 自带图标
- **WHEN** 用户安装 `icon` 为有效路径数据的插件
- **THEN** 侧栏、首页和插件中心显示该图形，样式与内置图标一致

#### Scenario: 更换图标
- **WHEN** 插件的新版本换了路径数据
- **THEN** 只更新插件即显示新图标，不需要更新客户端

#### Scenario: 无效内容
- **WHEN** `icon` 是未知名称，或含有路径命令、数字和分隔符以外的字符，或超过长度
- **THEN** 包被拒绝
