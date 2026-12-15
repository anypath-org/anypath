## 1. 桌面托管
- [x] 1.1 web/src-tauri/plugin-runtime 编写安装校验和生命周期测试，隔离目录运行真实 Syncthing
- [x] 1.2 接入 Tauri 命令、退出和更新处理，验证设备与目录操作
- [x] 1.3 web/src/platform 实现插件中心、面板和迁移，运行模拟桌面与 Web 回归
- [x] 1.4 更新文档、CI 和源码清单，运行项目检查、Windows 交叉构建与签名校验
- [ ] 1.5 实机验收 Windows、macOS 安装、重启与卸载（当前为 Linux 环境，Windows 和 macOS 实机验收待完成）

2026-12-15：本变更的功能已随 retire-plugins 从客户端、设备程序和服务端删除，1.5 不再验收。变更不合并规范直接归档，仅作历史记录。
