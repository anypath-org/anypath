import { t } from "../../i18n";
import { invoke } from "../invoke";
import { bundled } from "../transport";
import { useEffect, useRef, useState } from "react";
import { Overlay } from "../../navigation";
import { nativePermissions, type NativeOperation } from "../sdk";
import { target } from "../target";
import { CameraView, decode } from "../invitation";

// The macOS and Linux shells do not hand out the camera.
const live = !(bundled && ["macos", "linux"].includes(target.platform));
export type Request = { op: NativeOperation; value: string };
export function CapabilityPrompt({
  name,
  request: { op, value },
  reply,
}: {
  name: string;
  request: Request;
  reply: (value: string | null) => void;
}) {
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  const [camera, open] = useState(false);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  function complete(answer: string | null) {
    if (closed.current) return;
    closed.current = true;
    reply(answer);
  }
  async function read(file?: File) {
    if (busy) return;
    wait(true);
    try {
      let result: string | undefined;
      if (op === "clipboard.write") {
        if (bundled)
          await invoke("plugin:clipboard-manager|write_text", { text: value });
        else await navigator.clipboard.writeText(value);
        result = "ok";
      } else if (op === "clipboard.read")
        result = bundled
          ? await invoke<string>("plugin:clipboard-manager|read_text")
          : await navigator.clipboard.readText();
      else if (file && op === "file.pick") {
        if (file.size > 65536) throw Error();
        result = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
      } else if (file && op === "qr.scan") {
        if (
          file.size > 10 * 1024 * 1024 ||
          !["image/jpeg", "image/png", "image/webp"].includes(file.type)
        )
          throw Error();
        const image = await createImageBitmap(file);
        try {
          result = await decode(image, image.width, image.height);
        } finally {
          image.close();
        }
      }
      if (result === undefined || result.length > 16384) throw Error();
      complete(result);
    } catch {
      report(
        op === "file.pick"
          ? t("请选择 16,384 字符以内的 UTF-8 文本。")
          : op === "qr.scan"
            ? t("无法识别二维码，请选择 10 MB 以内的清晰图片。")
            : t("剪贴板不可用或内容过长，请检查系统权限。"),
      );
    } finally {
      wait(false);
    }
  }
  const scan = op === "qr.scan";
  // A screenshot is quickly pasted; phones use the camera instead.
  useEffect(() => {
    if (!scan) return;
    const paste = (e: ClipboardEvent) => {
      const image = [...(e.clipboardData?.files ?? [])].find((f) =>
        f.type.startsWith("image/"),
      );
      if (!image) return report(t("剪贴板里没有图片"));
      e.preventDefault();
      void read(image);
    };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  }, []);
  return (
    <Overlay close={() => complete(null)}>
      <h2>{t("插件权限 · {0}", name)}</h2>
      <p>{t("{0}。仅允许本次操作。", nativePermissions[op])}</p>
      {op === "clipboard.write" && <pre className="script-copy">{value}</pre>}
      {op === "file.pick" || scan ? (
        <label className="import-package">
          {scan ? t("选择二维码图片") : t("选择文本文件")}
          <input
            type="file"
            aria-label={scan ? t("选择二维码图片") : t("选择文本文件")}
            accept={
              scan ? "image/png,image/jpeg,image/webp" : "text/*,.json,.md,.csv"
            }
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void read(f);
            }}
          />
        </label>
      ) : (
        <button disabled={busy} className="primary" onClick={() => void read()}>
          {op === "clipboard.read" ? t("允许读取") : t("确认复制")}
        </button>
      )}
      {scan && target.platform !== "android" && (
        <p>{t("也可以直接粘贴二维码截图。")}</p>
      )}
      {scan && live && !camera && (
        <button
          disabled={busy}
          onClick={() => {
            report("");
            open(true);
          }}
        >
          {t("打开相机")}
        </button>
      )}
      {camera && (
        <CameraView
          found={(raw) => complete(raw)}
          fail={() => {
            open(false);
            report(t("摄像头不可用，请改为选择图片"));
          }}
        />
      )}
      <button onClick={() => complete(null)}>{t("取消")}</button>
      {error && <p role="alert">{error}</p>}
    </Overlay>
  );
}
