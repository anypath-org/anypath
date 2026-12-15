/**
 * 网页视图 API 1。宿主在插件文档最前注入 `anypath`，无需引入脚本。
 * 页面运行在沙箱框架内：可自绘界面并用 fetch、WebSocket 访问 HTTPS 地址，
 * 不能加载包外脚本、eval、Worker 或 WebAssembly，也读不到宿主页面。
 *
 * 页面铺满标题栏以下的内容区，框架背景透明。宿主在根元素上设置
 * `color-scheme` 和颜色变量 `--anypath-bg`、`--anypath-paper`、`--anypath-soft`、
 * `--anypath-text`、`--anypath-muted`、`--anypath-line`、`--anypath-accent`、
 * `--anypath-on-accent`、`--anypath-wash`（1.0.10-beta.9 起），切换外观时同步更新。
 */
declare const anypath: {
  readonly apiVersion: 1;
  /** 宿主通道接通后完成。此前发出的调用会排队。 */
  readonly ready: Promise<void>;
  /** 当前外观，ready 之后有效。 */
  readonly theme: "light" | "dark";
  onTheme(listener: (theme: "light" | "dark") => void): void;
  /** 当前空间内本插件的一段字符串，最多 65,536 个代码单元。需声明 storage。 */
  readonly storage: {
    get(): Promise<string>;
    set(data: string): Promise<string>;
  };
  /**
   * 请求一次宿主能力，每次由用户确认，取消或未声明时拒绝。
   * clipboard.write 复制 value；其余操作 value 留空，结果为读到的文字。
   */
  request(
    operation: "file.pick" | "clipboard.read" | "clipboard.write" | "qr.scan",
    value?: string,
  ): Promise<string>;
};
