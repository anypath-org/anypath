/** QuickJS API 1. No browser globals, paths or host handles are exposed. */
declare const anypath: {
  readonly apiVersion: 1;
  /** 界面语言（1.0.12 起；更早的客户端没有这个字段，按中文处理）。 */
  readonly language?: "zh" | "en";
  readonly template: string;
  readonly storage: { get(): string; set(data: string): void };
  readonly calculate?: (a: number, b: number) => number;
  escape(text: unknown): string;
  render(html: string): void;
  notice(text: string): void;
  on(action: string, handler: (fields: Record<string, string>) => void): void;
  request(
    operation: "file.pick" | "clipboard.read" | "clipboard.write" | "qr.scan",
    value: string,
    done: (result: string | null) => void,
  ): void;
};
