import { t } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Camera, Copy, ImagePlus, QrCode } from "lucide-react";
import { Overlay } from "../navigation";
import { invite, parseInvitation, type Space } from "./workspaces";

export function Share({ space, close }: { space: Space; close: () => void }) {
  const [src, set] = useState(""),
    [status, report] = useState("");
  const link = invite(space);
  useEffect(() => {
    import("qrcode")
      .then((m) => m.toDataURL(link, { width: 340, margin: 3 }))
      .then(set)
      .catch(() => report(t("二维码生成失败，可复制邀请链接")));
  }, [link]);
  return (
    <Overlay close={close}>
      <div className="invite">
        <h2>
          <QrCode />
          {t("分享空间")}
        </h2>
        {src && <img width="232" src={src} alt={t("空间邀请二维码")} />}
        <b>{space.name}</b>
        <small>{space.origin}</small>
        <p>{t("仅分享名称和地址，加入后仍需登录。")}</p>
        <label>
          <input
            aria-label={t("邀请链接")}
            value={link}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        </label>
        <button
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              report(t("已复制"));
            } catch {
              report(t("请选择上方链接手动复制"));
            }
          }}
        >
          <Copy />
          {t("复制邀请链接")}
        </button>
        <small role="status">{status}</small>
      </div>
    </Overlay>
  );
}

export async function decode(source: CanvasImageSource, w: number, h: number) {
  const scale = Math.min(1, 1280 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const { default: jsQR } = await import("jsqr");
  return jsQR(data, c.width, c.height)?.data;
}
// Reads QR codes from the camera until one is found.
export function CameraView({
  found,
  fail,
}: {
  found: (raw: string) => void;
  fail: (blocked: boolean) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let cancel = false,
      stream: MediaStream | undefined,
      timer = 0;
    const v = video.current!;
    async function frame() {
      if (cancel) return;
      try {
        if (v.videoWidth) {
          const raw = await decode(v, v.videoWidth, v.videoHeight);
          if (cancel) return;
          if (raw) return found(raw);
        }
      } catch {
        if (!cancel) fail(false);
        return;
      }
      timer = window.setTimeout(frame, 280);
    }
    async function open() {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancel) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        v.srcObject = s;
        await v.play();
        frame();
      } catch {
        if (!cancel) fail(true);
      }
    }
    open();
    return () => {
      cancel = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      v.srcObject = null;
    };
  }, []);
  return <video ref={video} muted playsInline />;
}
export function Scanner({
  accept,
  close,
}: {
  accept: (s: Space) => void;
  close: () => void;
}) {
  const [camera, start] = useState(false),
    [error, fail] = useState(""),
    [text, edit] = useState("");
  function read(raw?: string) {
    start(false);
    try {
      if (!raw) throw Error(t("未识别到二维码"));
      accept(parseInvitation(raw.trim()));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <Overlay close={close}>
      <div className="invite">
        <h2>
          <QrCode />
          {t("导入空间")}
        </h2>
        {camera && (
          <CameraView
            found={read}
            fail={(blocked) => {
              start(false);
              fail(
                blocked
                  ? t("摄像头不可用，请选择二维码图片或粘贴邀请链接")
                  : t("无法读取相机画面"),
              );
            }}
          />
        )}
        <div className="space-actions">
          <button
            onClick={() => {
              fail("");
              start(!camera);
            }}
          >
            <Camera />
            {camera ? t("关闭相机") : t("打开相机")}
          </button>
          <label className="import-package">
            <ImagePlus />
            {t("选择图片")}
            <input
              type="file"
              aria-label={t("二维码图片")}
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                start(false);
                try {
                  if (f.size > 10 * 1024 * 1024) throw Error();
                  const img = await createImageBitmap(f);
                  try {
                    read(await decode(img, img.width, img.height));
                  } finally {
                    img.close();
                  }
                } catch {
                  fail(t("请选择 10 MB 以内的有效图片"));
                }
              }}
            />
          </label>
        </div>
        <label>
          <input
            aria-label={t("粘贴邀请链接")}
            value={text}
            onChange={(e) => edit(e.target.value)}
            placeholder="anypath://join…"
          />
        </label>
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => read(text)}
        >
          {t("核对邀请")}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </Overlay>
  );
}
