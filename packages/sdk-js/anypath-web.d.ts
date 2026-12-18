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
/** 账号内一台设备（需声明 services 权限）。 */
type AnyPathDevice = {
  id: string;
  name: string;
  platform: "windows" | "macos" | "linux" | "android" | "server" | string;
  online: boolean;
  /** 本机。 */
  self: boolean;
  /** 设备当前发布的服务名；离线设备为上次看到的服务。 */
  services: string[];
  /** 当前连接路径：local、direct、relay、mesh 或 server（经空间服务器转发）。 */
  route: string;
};
declare const anypath: {
  readonly apiVersion: 1;
  /**
   * 宿主通道接通后完成，此前发出的调用会排队。结果中 platform 为
   * windows、macos、linux、android 或 web（浏览器）；mesh 表示当前空间
   * 是否启用设备组网（1.0.10 起）。
   */
  readonly ready: Promise<{
    platform?: "windows" | "macos" | "linux" | "android" | "web";
    mesh?: boolean;
  }>;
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
  /**
   * 以下需在清单中声明权限 services 和 `services: ["服务名"]`。未启用设备
   * 组网的空间里 devices() 为空数组。插件拿不到代理令牌、会话或设备凭据。
   */
  devices(): Promise<AnyPathDevice[]>;
  /**
   * 调用设备服务。path 相对服务根，可带查询串；请求体最多 64 MB，可为
   * Blob（宿主直接发送），响应体最多 32 MB。只转发 Range、Content-Type、
   * If-Match、If-None-Match 请求头。
   */
  call(
    device: string,
    service: string,
    path: string,
    init?: {
      method?: "GET" | "HEAD" | "PUT" | "POST" | "DELETE";
      headers?: Record<string, string>;
      body?: Blob | ArrayBuffer | string | null;
    },
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    body: ArrayBuffer;
  }>;
  /**
   * 把服务返回的文件保存到本机：桌面由用户选择位置，Android 存入下载目录，
   * 浏览器走浏览器下载。内容不经过插件。取消时为 null。
   */
  save(
    device: string,
    service: string,
    path: string,
    name: string,
    progress?: (p: { received: number; total?: number }) => void,
  ): Promise<{ name: string } | null>;
  /**
   * 由 AnyPath 打开播放器播放服务上的音视频，权限检查与 call 相同。
   * 桌面端还可交给本机已安装的播放器。插件拿不到播放地址，打开后即返回。
   */
  play(device: string, service: string, path: string, name: string): Promise<null>;
  /** 仅原生插件的设置界面：访问本机插件程序的 /local/ 接口。 */
  local(
    path: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ): Promise<{ status: number; type: string; body: string }>;
  /** 仅原生插件的设置界面：选择本机文件夹，返回绝对路径，取消时为 null。 */
  pickDirectory(): Promise<string | null>;
};
