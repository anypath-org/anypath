import { t, said } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { invoke } from "./invoke";
import { Overlay } from "../navigation";
import { routeText } from "./devices";
import { playAddress, saveFile, type ServiceHost } from "./services";
import { bundled } from "./transport";
import { target } from "./target";

// A file a plugin asked the host to play (openspec remote-playback).
export type Media = {
  device: string;
  service: string;
  path: string;
  name: string;
};
type Player = { id: string; name: string };

const audio = /\.(mp3|flac|wav|m4a|aac|ogg|oga|opus)$/i;
const message = (e: unknown) =>
  said(e instanceof Error ? e.message : typeof e === "string" ? e : "") ||
  t("无法播放");

// Checks the file first, so a missing file or a refused device reads as a
// reason instead of an empty player.
async function probe(src: string) {
  let r: Response;
  try {
    r = await fetch(src, {
      headers: { Range: "bytes=0-0" },
      credentials: bundled ? "omit" : "same-origin",
      cache: "no-store",
    });
  } catch {
    throw Error(t("无法连接设备，请稍后重试"));
  }
  await r.body?.cancel().catch(() => {});
  if (r.status === 404) throw Error(t("文件不存在或已被移走"));
  if (!r.ok) {
    const text = (await r.text().catch(() => "")).trim().slice(0, 200);
    throw Error(said(text) || t("无法播放（{0}）", r.status));
  }
  return {
    type: (r.headers.get("content-type") ?? "").split(";")[0].trim(),
    route: bundled ? (r.headers.get("x-anypath-route") ?? "") : "server",
  };
}

export function MediaPlayer({
  host,
  media,
  close,
}: {
  host: ServiceHost;
  media: Media;
  close: () => void;
}) {
  const { device, service, path, name } = media;
  const [src, setSrc] = useState("");
  const [kind, setKind] = useState<"audio" | "video">();
  const [route, setRoute] = useState("");
  const [error, setError] = useState("");
  const [broken, setBroken] = useState(false);
  const [players, setPlayers] = useState<Player[]>();
  const [note, setNote] = useState("");
  // The host is rebuilt whenever the device status refreshes; the address is
  // fetched once per file so the player does not reload from the start.
  const latest = useRef(host);
  latest.current = host;
  useEffect(() => {
    let open = true;
    playAddress(latest.current, device, service, path)
      .then(async (address) => {
        const found = await probe(address);
        if (!open) return;
        // A server that does not know the type says application/octet-stream.
        const sound =
          found.type.startsWith("audio/") ||
          (!found.type.startsWith("video/") && audio.test(name || path));
        const tag = sound ? "audio" : "video";
        setRoute(found.route);
        setSrc(address);
        setKind(tag);
        // A type the engine names and refuses is known before loading.
        if (
          found.type.startsWith(tag + "/") &&
          document.createElement(tag).canPlayType(found.type) === ""
        )
          setBroken(true);
      })
      .catch((e) => open && setError(message(e)));
    if (bundled && target.platform !== "android")
      invoke<Player[]>("players").then(
        (list) => open && setPlayers(list ?? []),
        () => open && setPlayers([]),
      );
    return () => {
      open = false;
    };
  }, [device, service, path, name]);
  const outside = (p: Player) =>
    invoke("play_with", { player: p.id, device, service, path }).then(
      () => setNote(t("已在 {0} 中打开", p.name)),
      (e) => setNote(message(e)),
    );
  const copy = () =>
    invoke("plugin:clipboard-manager|write_text", { text: src }).then(
      () => setNote(t("已复制，可粘贴到其他播放器，12 小时内有效")),
      (e) => setNote(message(e)),
    );
  const download = () =>
    saveFile(host, device, service, path, name, () => {}).catch((e) =>
      setNote(message(e)),
    );
  const Tag = kind;
  return (
    <Overlay close={close} label={name}>
      <h2>{name}</h2>
      <div className="player">
        {error ? (
          <p role="alert">{error}</p>
        ) : !Tag ? (
          <p>{t("正在连接…")}</p>
        ) : broken ? (
          <p role="alert">
            {t(
              "无法在 AnyPath 内播放此格式{0}",
              players?.length ? t("，可用下面的播放器打开") : "",
            )}
          </p>
        ) : (
          <Tag
            src={src}
            controls
            autoPlay
            preload="metadata"
            onError={() => setBroken(true)}
          />
        )}
        {route && !error && (
          <p className="player-route">{routeText[route] ?? ""}</p>
        )}
        {!error && (
          <div className="actions">
            {players?.map((p) => (
              <button key={p.id} disabled={!src} onClick={() => outside(p)}>
                {t("用 {0} 打开", p.name)}
              </button>
            ))}
            {bundled ? (
              <button disabled={!src} onClick={copy}>
                {t("复制播放地址")}
              </button>
            ) : (
              <button onClick={download}>{t("下载")}</button>
            )}
          </div>
        )}
        {!error && players?.length === 0 && (
          <p className="player-route">
            {t(
              "本机未找到支持的播放器（如 VLC、mpv），可复制播放地址到其他播放器打开",
            )}
          </p>
        )}
        {note && <p role="status">{note}</p>}
      </div>
    </Overlay>
  );
}
