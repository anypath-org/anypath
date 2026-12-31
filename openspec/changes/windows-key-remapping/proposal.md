# Proposal
## Why
用户希望沿用熟悉的组合键调用 Windows 自带截图工具，减少在不同应用之间切换时记忆不同快捷键的负担，同时可以在个人工具里停用或修改配置。
## What Changes
- Windows 设置页提供本地快捷键映射，预填截图组合，默认停用。
- 点一下后在键盘上直接按下即可录入，被系统占用的组合改为手动选择。主键增加空格、方向键、PrintScreen、标点等，部分按键可以单独使用（2026-12-31 用户确认）。
- 注册冲突时提示，不覆盖其他程序的热键。
## Capabilities
### New Capabilities
- windows-shortcuts — 本机快捷键配置、注册与触发。
### Modified Capabilities
无。
## Impact
Windows Tauri、设置页和冒烟测试。服务端不保存或执行映射。
