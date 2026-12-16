## ADDED Requirements
### Requirement: 模块与工作空间
应用 SHALL 从注册表生成可用导航、命令和首页，提供 HTTPS 实例入口；已登录过的空间可离线打开（见 `remove-local-space`）。
#### Scenario: 断网启动
- **WHEN** 用户断网打开曾登录的空间
- **THEN** 可使用已安装的插件，不请求远程业务数据
#### Scenario: 关闭模块
- **WHEN** 用户停用模块并刷新
- **THEN** 导航、搜索与概览不再暴露对应入口
### Requirement: 插件生命周期
应用 SHALL 提供官方模块管理、签名插件安装、授权、升级、回滚和卸载。
#### Scenario: 导入异常
- **WHEN** 签名无效、作者变化、未知权限或接口版本不兼容
- **THEN** 拒绝安装并保留原版本
#### Scenario: 授权与撤销
- **WHEN** 用户从市场安装插件并撤销权限
- **THEN** 插件不能继续使用相应数据，卸载清除其私有数据
### Requirement: 发行与设备
项目 SHALL 提供独立设备接入、可验证的 SDK 示例及无私人配置的源码包。
#### Scenario: 私有审查
- **WHEN** 在隔离目录解压候选发行包
- **THEN** 可复建服务和界面，无需私人域名或发布密钥
#### Scenario: 私有跨平台打包
- **WHEN** 维护者手动启动客户端打包任务
- **THEN** 生成带版本和架构的桌面安装包与 Android APK，验证文件摘要，密钥不进入构建产物，构建不更新生产清单
#### Scenario: 多平台发行
- **WHEN** 维护者发布经校验的完整客户端版本
- **THEN** 官网 SHALL 展示版本、日期、升级说明、九种安装包及校验值，提供 Android 扫码下载并按可识别系统推荐，保留手动选择，Windows x64 以外的渠道不得误用 x64 更新

### Requirement: 客户端构建和签名
维护者 SHALL 按 `docs/releasing.md` 的平台矩阵复现打包。构建记录应包含源码提交、版本、目标架构、产物摘要和验收范围。构建、切换线上更新与创建 Release 分开执行。

#### Scenario: 单平台与全量构建
- **WHEN** 手动运行 Client packages 或推送与源码版本一致的 `build-vX.Y.Z` 标签
- **THEN** 按所选目标构建，标签默认构建全部六个 CI 目标，生成八个文件和分目标校验清单。Windows x64 在可信发行机另行生成。仅构建时不得改动官网、推送更新或创建正式 Release

#### Scenario: macOS 双架构
- **WHEN** 选择 `macOS`
- **THEN** macOS 构建机分别生成 Intel 和 Apple Silicon 的临时签名应用，用 lipo 和 codesign 检查架构与签名，用 hdiutil 创建并验证两个含 Applications 链接的 DMG。没有完成公证时须明确说明

#### Scenario: Windows 安装包
- **WHEN** 生成 x64 和 ARM64 的 NSIS 安装包
- **THEN** 两者均包含同架构的设备程序。x64 校验更新签名、版本绑定和清单，ARM64 不生成 x64 更新产物。不得把更新签名描述为 Authenticode 签名

#### Scenario: Linux 双格式
- **WHEN** 在匹配架构的 Linux 构建机打包
- **THEN** x64 和 ARM64 各生成 DEB 与 AppImage，校验包架构、内容和 AppRun。分别记录静态检查、隔离桌面启动和真机验收结果

#### Scenario: Android 发行签名
- **WHEN** ARM64 APK 从 CI 转移到签名机
- **THEN** 校验原始摘要、包名、版本码和 ABI，使用既有发行证书签署已对齐的 APK，复核签名与证书指纹，重新计算摘要。未签名 APK、密钥及口令文件不得进入公开目录

#### Scenario: 上线与失败处理
- **WHEN** 准备发布正式版本
- **THEN** 先校验九份安装包和七份平台架构索引，核对官网链接、二维码及 Windows 更新清单，再推送 `vX.Y.Z` 标签。正式工作流从线上重新校验后创建私有 Release。任何不一致都应停止后续切换，保留旧版入口，不覆盖已发布文件
