# AnyPath 开发约定

用简体中文沟通、撰写需求与决策。保留代码标识符、上游技能原文和 OpenSpec 结构关键字。先读相关代码、README.md、openspec/specs/<能力>/spec.md 和已有变更。ROADMAP.md 只描述方向，不自动授权实施。

## 任务分流

- 问答、文案、纯样式改动和不改变外部行为的小修复直接处理，做针对性验证。缺陷修复采用 systematic-debugging，先复现，尽可能先写失败的回归测试。
- 新功能、接口或行为变化、跨端改动及重大重构使用 OpenSpec。需求有实质歧义时用 brainstorming 或 openspec-explore 澄清一次，已有明确结论时直接复用。
- 项目技能位于 .agents/skills/。技能中裸写的 openspec 命令均从根目录用 pnpm --silent openspec 执行。项目使用 pnpm（版本见 package.json 的 packageManager），缺少依赖时在根目录运行 pnpm install --frozen-lockfile。web/ 是独立的 pnpm 项目，用 pnpm --dir web install --frozen-lockfile 单独安装依赖。
- 不因技能默认值重复建计划、要求再次批准已确认事项、自动提交、创建工作树或启动子代理。用户明确要求时再执行这些操作；部署前的提交与推送按下文“部署”一节执行。

## 一个需求只保留一套文件

1. 先运行 pnpm --silent openspec list --json。继续已有需求时读取对应目录、status 和 instructions apply，核对代码与任务状态，避免另开同名变更。
2. 用 openspec-propose 在 openspec/changes/<变更名>/ 写 proposal.md、specs/<能力>/spec.md、必要时的 design.md 和 tasks.md。需求描述范围与验收场景，设计描述取舍。长期架构决策记入 docs/decisions/ 并从设计引用。
3. Superpowers 的 brainstorming 和 writing-plans 直接完善上述文件。仅用 tasks.md 跟踪任务，采用编号复选框，列明目标文件、测试与验收方式。禁止另建 docs/superpowers/ 下的设计或计划。不要把未上线的设想写进当前规范。
4. openspec-apply-change 负责读取进度，executing-plans 按同一清单逐项实施。用 test-driven-development 先跑失败测试，再实现并重构。对照验收场景审查差异。仅在相应验证通过后勾选，受阻项保留未勾选并注明原因。
5. 用 openspec-verify-change 对照需求验收，用 verification-before-completion 核对本次运行结果，说明未覆盖平台。验收完成后用 openspec-archive-change 一次性合并规范并归档，复跑 pnpm run spec:check。若只要求提案或仍有未验收需求，保留变更。

## AnyPath 验证与边界

- 规范改动运行 pnpm run spec:check，工具集成改动另跑 pnpm run workflow:test。
- Go 改动运行 go test ./... 和 go vet ./...。Web 改动运行 pnpm --dir web run build。跨端下载、预览或认证链路按 README.md 运行 scripts/smoke.sh。交叉编译和模拟网盘的结果要与实机结果分开报告。
- 官方空间等同于官方运营的默认自建空间（docs/decisions/0012-space-boundary.md）。服务端不写官方专用逻辑，差异只来自配置。客户端不按官方地址分支，只按空间声明启用功能。确需不一致时先请用户明确确认，再记入 0012 的差异表。
- 保持管理员、AI 写入和设备凭据隔离。禁止将 .env、真实密钥、私人文件及 rclone 配置放入规范或提交。同步测试用隔离目录，下载测试用模拟网盘。

## 部署

- 部署前先合进主目录：要部署的代码改动（含 rd-test 上的开发服务端与官方空间 `anypath-space`），先只提交本任务的改动（不提交其他会话未提交的文件、密钥或运行数据），`git fetch` 后变基或合并到最新 `origin/main`，再合进主目录 `/home/shawn/code/anypath-org/anypath` 的 `main`（快进；不得覆盖主目录里其他会话未提交的改动，冲突无法安全解决就停止部署并报告），在合并结果上完成本项目要求的验证，然后快进推送 `git push origin main`（禁止强推；被拒时重新获取、整合、验证后再推）。部署只在主目录完成上述合并后进行，回复写明部署的提交号；合并或推送无法完成时不部署。用户明确要求“不推送”“仅本地修改”或“不部署”时遵从。本条授权提交本任务改动并快进推送 `origin/main`，不授权强推、改写远端历史、打标签或推送其他分支。

## 客户端打包与发布

- 打包前阅读 [各平台发行规范](docs/releasing.md)。核对目标、版本、源码提交和签名环境。单独构建 macOS 双架构时选 Client packages 的 `macOS`，全量发行另含签名机生成的 Windows x64。
- 区分构建标签 `build-vX.Y.Z` 和发行标签 `vX.Y.Z`。打包即推送：产物验证通过后，把本次构建的每个平台签名并推送到版本对应的应用内更新通道（测试版进测试渠道，正式版进正式渠道），安装包同时放入下载站 `clients/X.Y.Z/`，无需再次确认。官网与下载索引切换、发行标签和创建 Release 仍只在用户授权发布时执行。
- 构建流程、产物命名、签名或更新路径变更时，同步维护发行规范。交付时区分签名与公证、包体校验与真机测试。
