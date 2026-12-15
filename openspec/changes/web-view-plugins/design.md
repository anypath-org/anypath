## 清单

```json
{
  "apiVersion": 1,
  "view": "web",
  "id": "org.anypath.business.currency",
  "name": "汇率计算器",
  "version": "1.0.0",
  "description": "…",
  "icon": "chart",
  "engines": { "anypath": ">=1.0.10" },
  "permissions": ["storage"],
  "html": "<!doctype html>…"
}
```

`html` 是一份完整文档，脚本、样式和图片全部内联。`permissions` 只列经通道使用的宿主能力（`storage`、`clipboard.read`、`clipboard.write`、`file.pick`、`qr.scan`）。显示界面和联网是视图本身的性质，不设单独权限，安装确认框固定显示“可显示任意界面并访问互联网，AnyPath 不审查其行为”。

## 加载

1. 宿主用 parse5 解析 `html`，取出每个内联 `<script>` 的文本算 SHA-256。带 `src` 的脚本在校验时即拒绝。
2. 在 `<head>` 最前插入内容安全策略和通道脚本（通道脚本也计入摘要）：
   `default-src 'none'; script-src 'sha256-…' …; style-src 'unsafe-inline'; img-src https: data: blob:; media-src https: data: blob:; font-src data:; connect-src https: wss:; form-action 'none'; base-uri 'none'`
3. 以 `<iframe sandbox="allow-scripts" allow="" referrerpolicy="no-referrer" srcdoc>` 加载。框架无边框、背景透明，高度延伸到窗口底部；插件名称只由页面标题栏显示，不再套卡片和第二个标题，避免多层边框和两种底色。
4. 框架加载后宿主经 `postMessage` 交出一个 `MessagePort`，之后只在该端口通信。
5. 内容安全策略管不住框架自行跳转。框架第二次触发加载事件即说明它离开了签名文档，宿主关闭端口、移除框架并提示“插件离开了自身页面，已停止运行”。`<base>` 和 `<meta http-equiv>` 在加载前移除。

不允许 `unsafe-eval` 和 `wasm-unsafe-eval`：`eval(await fetch(…))` 与下载 WASM 都等同于执行远程代码。代价是依赖运行时编译模板的框架要预编译后再打包。

## 通道

请求与应答按编号配对。`storage.get`、`storage.set` 不弹框，上限 65,536 个代码单元：插件数据与插件列表同存于 `localStorage`，再大会挤占各空间共用的配额。剪贴板、选文件、扫码沿用现有确认框，同一时刻只受理一个，其余直接拒绝。跨框架无法可靠判断用户操作，因此不设“用户操作后短时间内”的条件，由确认框把关。注意浏览器本身允许沙箱框架在用户点击时用 `document.execCommand("copy")` 写剪贴板（Chromium 实测，`allow=""` 也可），这属于网页能力，不经通道也不弹框；读取剪贴板仍须经通道确认。宿主另下发实际生效的外观（浅色或深色，不传“跟随系统”）和客户端配色。通道脚本据此在根元素设置 `color-scheme` 和 `--anypath-*` 颜色变量，插件不必自己处理就能与宿主一致。未声明的权限一律拒绝。

## 隔离探测

每次应用启动第一次打开网页视图前，先以相同的沙箱属性加载一份宿主内置的探测页。探测页检查框架内是否有 `__TAURI_INTERNALS__`，有则调用无害的 `update_progress`。不存在或被拒绝视为通过；调用成功、2 秒内没有结果或 5 秒内探测页没有回话，本次运行停用网页视图并提示“当前系统无法安全运行此类插件”。浏览器版宿主自身没有原生通道，直接通过。

Linux 上 `webkit.messageHandlers.ipc` 在框架内可见且无法遮蔽，能否调用只取决于调用密钥是否泄露（见 0010）。宿主从不把密钥或 `__TAURI_INTERNALS__` 的任何内容传入框架，探测不覆盖这条途径。

探测只是底线。Windows、macOS、Linux、Android 各自在真机通过探测后才在该平台放开，见 tasks。

## 存储

网页视图的签名包和回滚包存入 IndexedDB，`localStorage` 中的插件列表以包的 SHA-256 引用它。安装先写包再写列表；进入空间时按引用取回再验签，取不到的条目按损坏处理进入隔离区；加载后清除没有任何列表引用的包。原因：两份 512 KiB 的包加上 Base64 膨胀会逼近 `localStorage` 的配额。页面和脚本视图仍在 `localStorage`。IndexedDB 不可用时拒绝安装网页视图插件。

## SDK

`packages/sdk-js/build.mjs <目录> <输出>` 识别 `view: "web"`：读取 `index.html`，把相对路径的脚本、样式内联，图片转 data URL，超限或含远程脚本时报错。通道脚本由宿主注入，插件无需引入文件，类型定义见 `packages/sdk-js/anypath-web.d.ts`。模块脚本需先由作者合并为普通脚本。待客户端更新时暂存的升级包（`plugin-stage:`）不含网页视图包，这类插件在客户端更新后从市场升级。签名、注册表和兼容性检查命令不变。

## 汇率计算器

1.0.1 起采用卡片网格：每个币种一张卡片，宽屏多列、窄屏单列；每张卡片都能输入金额，在哪张输入哪张就是基准（规范中“点美元切换基准”即聚焦美元卡片）；添加币种为弹出面板，入口只在右上角（1.0.3 起去掉卡片末尾的虚线入口），移除按钮悬停时显示；1.0.2 起金额旁有复制按钮（框架内直接写剪贴板，不需要 clipboard.write 权限），卡片可拖动排序：鼠标移动几像素即开始，触屏长按开始，悬停时出现的握柄上可直接拖或按方向键；图标为货币符号加按代码固定的色相，不用国旗。

- 顶部是基准币种和金额。下方列表是用户添加的币种及换算结果，点某一行把它设为基准。
- “添加币种”按代码、中文名或国家搜索全部币种，点结果加入列表；每行可移除。首次打开预置人民币、美元、欧元、日元、港币。
- 打开时若缓存超过更新周期则拉取，显示汇率时间，可手动刷新。列表、金额和最近一次汇率存入插件数据，断网照常换算。
- 不带国旗图片，每行以币种代码和中文名标识。全部币种的旗帜会让包体接近注册表 1 MB 的总上限，系统 emoji 在 Windows 上又不显示国旗。
- 汇率接口须返回 `Access-Control-Allow-Origin: *`（框架来源为 `null`）。数据格式 `{ "date": "YYYY-MM-DD", "rates": { "USD": 1, "CNY": 7.1 } }`，以任一货币为基准均可。缓存超过 6 小时在打开时更新。
- 可选币种为内置的约 95 种常见货币与汇率数据的交集。

## 未决

1. **汇率来源（已定）。** 服务器每 6 小时从 fawazahmed0 currency-api（CC0 1.0，每日更新）拉取，校验后生成 `https://anypath.org/data/rates.json`，插件只访问这一份：内地可达、跨域可控、换上游不必重新签发插件。上游不可用或数据异常时保留上一份。实测过的其他来源：open.er-api.com（166 种，条款要求署名）、frankfurter（欧洲央行 29 种，未见跨域头）。
2. **官方市场的定位。** 第三方网页视图插件上架前是否人工审查，或在市场与用户协议中写明未经审查。目前市场只有官方插件，可后定。
