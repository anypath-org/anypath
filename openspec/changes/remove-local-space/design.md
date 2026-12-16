## Context

- `web/src/platform/transport.ts` 的 `localStart` 在原生客户端或 `/?local=1` 为真；`main.tsx` 中 `local = localStart && !active` 决定进入本地空间，使用存储槽 `anypath.v1.local`，首页为 `LocalHome`（服务器管理 + 本地工具），顶栏显示「本地模式」。
- 官方构建（`VITE_ACCOUNTS_URL`）启动时打开官方账号空间，`active.origin === accountsServer` 时一次性把 `anypath.v1.local` 迁入账号空间。离开官方空间（「使用自建服务器」）即进入本地空间。
- Windows 按键映射在 `local || accountMode` 时由宿主启用。
- 多个测试用 `/?local=1` 免服务器装载插件。

## Goals / Non-Goals

**Goals:** 删除 `local` 分支和相关文案；起始页只剩服务器列表；离线时已登录空间可用；遗留数据不丢。

**Non-Goals:** 自建空间本身的去留与功能（另议）；改变官方账号的登录、注册流程；改变插件按空间隔离的存储方式。

## Decisions

### 1. 起始页是服务器列表，不是一个空间
`LocalHome` 改为 `ServerList`：保留现有 `Manager` 的添加、编辑、移除与「上次连接」恢复，去掉「本地工具」区；「扫码加入」属于旧邀请流程，由 `self-hosted-mesh` 移除，本变更暂不改动。它不是空间，没有侧栏、插件中心和设置页。官方构建在列表顶部显示「AnyPath 官方账号」卡片，点击回到官方账号空间（未登录则显示登录页）。

设置页「空间」一节的按钮和快速前往命令在所有空间统一为「切换空间」，打开服务器列表（官方构建中官方空间置顶），取代「返回本地空间」与「使用自建服务器」。

备选：保留本地空间但隐藏。仍要维护一套无服务器的分支，放弃。

### 2. 离线可用
原生客户端的会话已保存在系统凭据库或应用目录，插件配置在按来源分开的本地存储中。冷启动时若服务器不可达，用已保存会话进入空间，插件页、按键映射、设置照常可用，需要服务器的操作（插件市场、设备列表）显示离线。浏览器版离线时页面本身无法加载，不在范围内。实施时先以断网冷启动测试确认现状，缺什么补什么。

### 3. 按键映射
宿主启用条件从 `local || accountMode` 改为「当前打开的空间已就绪」。切换空间时按新空间的配置重新启用或停用。

### 4. 迁入旧数据
沿用官方构建已有的一次性迁入，推广到任何空间：打开空间时若该空间存储槽为空且存在 `anypath.v1.local`，迁入后删除 `anypath.v1.local`。插件私有数据（IndexedDB 中按存储槽区分的部分）一并迁移。

### 5. 测试改造
新增测试辅助 `web/test-space.mjs`：用 Playwright 路由模拟一个已登录的自建空间（`/workspace/info`、`/api/session`、`/api/events`），替代 `/?local=1`。插件相关测试改为打开该模拟空间。`web/smoke.mjs` 用临时测试空间的账号登录。

### 6. 其他未归档变更
以下变更的需求提到本地空间，实施本变更时把相应语句改为「空间」或删除，并在各自 tasks.md 注明：`open-platform`（离线本地空间）、`bundled-workspaces`（本地工具）、`workspace-onboarding`（本地空间保存地址）、`official-accounts`（迁移场景改为本变更的迁入规则）、`no-default-plugins`、`official-market-check`（本地空间场景）、`windows-signed-updates`（打开本地空间）、`retire-plugins`（顶栏本地模式）。

## Risks / Trade-offs

- [不登录就不能使用任何插件] → 官方构建本来如此；非官方构建需要自建服务器，README 说明。
- [离线冷启动可能依赖服务器响应] → 先写断网冷启动测试，作为验收前提。
- [测试改造面广] → 统一模拟空间辅助函数，一次替换。

## Migration Plan

随下一个客户端测试版发布。旧数据迁入不可逆，迁入前不删除；回滚到旧版本时 `anypath.v1.local` 已删除，旧版本的本地空间为空，插件仍在已迁入的空间中。
