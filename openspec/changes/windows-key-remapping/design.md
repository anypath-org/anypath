# Design
## Context
用户选择 Windows 全局、多组自定义，适用于运行期间。
## Goals / Non-Goals
支持带修饰键的组合，不提供宏、脚本或开机服务。
## Decisions
原生线程用 RegisterHotKey 和消息循环，松键后用 SendInput。仅正式站点主窗口可请求读取或保存配置，原生确认后才更改。Web 无直接按键发送接口，配置仅存在应用本地目录。先注册新增组合，保存成功后释放废弃组合，失败时撤销新增。
## Risks / Trade-offs
其他应用或系统占用可能导致注册失败。受 Windows 权限限制，提升权限窗口和系统保留组合不保证可用。
