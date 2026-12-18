## 1. 文件管理界面（plugins 仓库 `files/`，不需要新客户端）

- [x] 1.1 `logic.js` 增加短时间格式、筛选和「列表是否变化」的比较，先在 `test.mjs` 写失败测试。验收：`node ../plugins/files/test.mjs`
- [x] 1.2 先改 `browser.test.mjs` 为新界面的失败测试：窄屏逐级进入与返回、传输面板不滚动可见、完成提示、筛选、刷新按钮与静默刷新（对方新增文件后出现）、设备上线后出现；保留原有上传、同名、改名、删除、离线、Android 只读场景
  - 2026-12-16：`logic.js` 的测试先失败后通过；浏览器测试与界面是同一轮写的，没有单独先跑出失败。「设备上线」以设备离线后恢复、点刷新重新出现共享和目录来覆盖，没有模拟全新设备加入。下拉刷新的触摸手势没有自动化测试。
- [x] 1.3 实现 `index.html`、`style.css`、`main.js`：两种布局、图标、行内操作与菜单、传输面板与提示、刷新与下拉刷新、筛选。验收：1.1、1.2 通过
- [x] 1.4 文件服务设置界面改为卡片并统一提示（`files-service/`），`settings.test.mjs` 同步。验收：`node ../plugins/files-service/settings.test.mjs`、`go test ./...`
- [x] 1.5 取消停留时每 30 秒的静默刷新（`files/main.js`），保留回到页面、获得焦点、刷新按钮和下拉刷新。`browser.test.mjs` 用可控时钟快进 5 分钟，断言期间不再读取文件夹。验收：`node ../plugins/files/browser.test.mjs`
  - 2026-12-18：测试先失败（快进期间多出 3 次读取），去掉定时器后通过；`files/test.mjs`、`local.test.mjs`、`sync.test.mjs` 与 `drives/browser.test.mjs` 通过。随下一版文件插件上架后生效。
- [x] 1.6 隐藏文件开关（`files/logic.js` 的 `hiddenName`、`main.js`、`index.html`、`style.css`）：默认不显示以「.」开头的和 Thumbs.db、desktop.ini，列表末尾显示数量和开关。先在 `test.mjs`、`browser.test.mjs` 写失败测试。验收：两者通过，截图核对
  - 2026-12-19：`test.mjs` 先失败后通过；浏览器测试与实现同轮写成。`local.test.mjs`、`sync.test.mjs` 与网盘的三个界面测试通过（网盘共用这套页面，下次上架网盘时一并带上）。开关不保存，关闭插件后恢复为不显示：网页插件保存设置需要另加 `storage` 权限，升级时要重新授权。Windows 文件的「隐藏」属性不在判断范围内。

## 2. 发布第一步

- [x] 2.1 版本：文件管理 1.1.0、文件服务 1.0.2；跑 plugins 与 registry 的 `check.mjs`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`
- [x] 2.2 签名、上传程序、上架并在线核对（用户已同意先发一版界面更新）
  - 2026-12-16：文件管理 1.1.0、文件服务 1.0.2 已上架（plugins 提交 5f5ac6b，registry 提交 8c51d53）。文件服务的程序沿用 1.0.0 的同一批文件，摘要一致；五个程序地址、市场目录和两个签名包均已在线核对。`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`files/browser.test.mjs`、`files/test.mjs`、`files-service/settings.test.mjs`、`go test ./...`、两侧 `check.mjs` 通过。
  - 2026-12-16：用户在 Windows 上发现 .exe 的图标错位：图标类名 `app` 与页面布局的类名相同，图标套上了布局的网格和内边距。布局类改名，新增「每个类型图标都在自己的色块内」的断言（修复前失败），文件管理 1.1.1 已上架。
- [ ] 2.3 真机：Windows、macOS、Android 上浏览、下载、刷新

## 3. 第二步：打开文件与批量下载（需要新客户端）

- [ ] 3.1 在 `design.md` 补充宿主接口（保存结果的标识、打开、显示、批量保存），更新 `docs/platform.md`
- [ ] 3.2 宿主实现与测试：`services.ts`、`web/panel.tsx`、`bridge.ts`、`node.rs`、Android 原生层；`web/services.test.mjs` 先写失败测试
- [ ] 3.3 插件接入：完成提示的「打开」「打开所在文件夹」，多选与批量下载
- [ ] 3.4 发版与真机验收（发版需用户授权）
