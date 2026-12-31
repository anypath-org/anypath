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
/** 清单中的一个快捷键动作在这台电脑上的情况（需声明 hotkeys 权限）。 */
interface AnyPathHotkey {
  id: string;
  title: string;
  /** 供显示的按键，如 "Ctrl+Alt+A" 或 "⌃⌥A"；停用时为 null。 */
  key: string | null;
  /** 用户改过按键，可以恢复默认。 */
  custom: boolean;
  /** busy 为已被占用，off 为已停用，unknown 为还没有注册结果。 */
  state: "ok" | "busy" | "invalid" | "unsupported" | "off" | "unknown";
}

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
  /** 界面语言，页面载入时确定（1.0.12 起；更早的客户端没有这个字段，按中文处理）。 */
  readonly language?: "zh" | "en";
  /**
   * 宿主通道接通后完成，此前发出的调用会排队。结果中 platform 为
   * windows、macos、linux、android 或 web（浏览器）；mesh 表示当前空间
   * 是否启用设备组网（1.0.10 起）。background 表示这是桌面客户端运行的
   * 后台实例（需声明 background）；device 是本机为本空间中本插件生成的随机
   * 标识，同一设备上的页面和后台实例相同，不同插件不同，卸载后不变。
   */
  readonly ready: Promise<{
    platform?: "windows" | "macos" | "linux" | "android" | "web";
    mesh?: boolean;
    background?: boolean;
    device?: string;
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
   * 账号内所有设备共用的一段字符串，保存在空间服务器上，最多 65,536 个代码单元。
   * 需声明 sync；空间未声明 pluginData 时报「此空间不支持同步数据」。
   * 写入须带上次读到的版本号（首次为 0），版本不一致时 ok 为 false 并给出当前内容。
   * time 为空间服务器的当前时间（毫秒），用于校准本机时钟。断网时 get 返回上次
   * 读到的内容并带 offline: true，set 失败。
   */
  readonly sync: {
    get(): Promise<{ value: string; revision: number; time: number; offline?: true }>;
    set(
      value: string,
      revision: number,
    ): Promise<
      | { ok: true; revision: number; time: number }
      | { ok: false; value: string; revision: number; time: number }
    >;
    /** 其他设备、本机的其他实例修改或清除后通知；清除后 value 为空、revision 为 0。 */
    onChange(listener: (doc: { value: string; revision: number; time: number }) => void): void;
  };
  /**
   * 请客户端加密（1.0.13 起，浏览器中拒绝）。需声明 secret；setup 另需 sync。
   * 插件拿不到任何密钥。密文只有本插件能打开。
   */
  readonly secret: {
    /** 在本机加密保存的一段文字，断网可用，最多 524,288 个代码单元；没有时为空串。 */
    get(): Promise<string>;
    set(text: string): Promise<null>;
    /**
     * 确保本机有账号的同步密钥。已有时直接返回 true，否则由客户端请用户新建或
     * 输入；用户取消时为 false。断网时报错。
     */
    setup(): Promise<boolean>;
    /** 用账号的同步密钥加密，结果交给 sync.set。本机没有密钥时报错。 */
    seal(text: string): Promise<string>;
    /**
     * 打开 seal 的结果。打不开（密钥已在别处更换、本机还没有密钥或内容损坏）时为
     * null。current 为 false 表示用的是更换前的密钥，应重新加密后写回。
     */
    open(sealed: string): Promise<{ text: string; current: boolean } | null>;
    /** 用用户输入的密码加密后存成文件，返回文件名；取消时为 null。 */
    backup(text: string): Promise<string | null>;
    /** 从备份文件取回文字；取消时为 null。 */
    restore(): Promise<string | null>;
  };
  /**
   * 显示系统通知，或用 at（本机时间的毫秒数）预约未来 24 小时内的通知。只在
   * 电脑上可用，需声明 notifications。系统通知的标题是插件名称，title（最多
   * 64 个字符）和 body（最多 256 个字符）在正文中。id 相同的预约相互替换，
   * 省略时为 "default"；每个插件最多 16 个未到期的预约。预约只保存在本机
   * 内存中，退出客户端、停用或卸载插件时取消。
   */
  readonly notify: {
    (notice: { title: string; body?: string; at?: number; id?: string }): Promise<null>;
    cancel(id?: string): Promise<null>;
  };
  /**
   * 后台实例收到清单 hotkeys 中某个动作被按下，参数为动作的 id。需声明
   * hotkeys 和 background；插件拿不到按键内容。
   */
  onHotkey(listener: (action: string) => void): void;
  /**
   * 本插件在这台电脑上的快捷键，需声明 hotkeys；手机和浏览器上拒绝。修改只在用户
   * 正在使用插件页面时接受，后台实例不能调用；都返回最新的按键。
   */
  readonly hotkeys: {
    list(): Promise<AnyPathHotkey[]>;
    /**
     * 等用户按下该动作的新按键，由 AnyPath 接收并保存，页面在此期间收不到按键。
     * 按 Esc、点击别处或切换窗口时取消，按键不变。组合不合要求时用 problem 告知
     * 原因并继续等待。已停用的动作要先 reset。
     */
    record(
      action: string,
      problem?: (text: string) => void,
    ): Promise<AnyPathHotkey[]>;
    /** 停用一个动作。 */
    disable(action: string): Promise<AnyPathHotkey[]>;
    /** 恢复默认按键，也用来重新启用。 */
    reset(action: string): Promise<AnyPathHotkey[]>;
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
  /**
   * 让页面铺满整个内容区，连同标题栏那一行（1.0.11-beta.12 起，之前没有此方法）。
   * 宿主不再显示插件名称和留白。left 到 right（页面坐标，像素）是页面在这一行里空着的
   * 部分，用来拖动窗口，位置变化时再次调用。窗口按钮占用的空间由 CSS 变量给出：
   * --anypath-title-height、--anypath-title-left、--anypath-title-right，
   * 宿主需要显示自己的标题栏时都为 0px。
   */
  titleBar?(left: number, right: number): Promise<null>;
  /** 仅原生插件的设置界面：选择本机文件夹，返回绝对路径，取消时为 null。 */
  pickDirectory(): Promise<string | null>;
};
