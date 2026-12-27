import { t, said } from "../i18n";
import { Enter, hasSession } from "./transport";
import { useContext, useEffect, useRef, useState } from "react";
import { invoke } from "./invoke";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import {
  Server,
  QrCode,
  ArrowRight,
  Plus,
  Pencil,
  Trash2,
  Share2,
  LoaderCircle,
} from "lucide-react";
import { Overlay } from "../navigation";
import { Share, Scanner } from "./invitation";
import {
  normalize,
  parseInvitation,
  displayName,
  probe,
  readList,
  remember,
  slot,
  type List,
  type Space,
} from "./workspaces";

let initial = true;
function stored() {
  try {
    return readList(
      localStorage.getItem(slot),
      localStorage.getItem("workspace.url"),
    );
  } catch {
    return readList(null, null);
  }
}
export function useIncoming(bundled: boolean) {
  const [incoming, send] = useState(bundled ? "pending" : "");
  useEffect(() => {
    if (!bundled) return;
    let stop = false,
      off: (() => void) | undefined;
    function receive(urls: string[] | null) {
      const raw = urls?.find?.((u) => u.startsWith("anypath:"));
      if (!stop && raw) {
        send(raw);
      }
    }
    onOpenUrl(receive)
      .then((f) => (stop ? f() : (off = f)))
      .catch(() => {});
    getCurrent()
      .then(receive)
      .catch(() => {})
      .finally(() => {
        if (!stop) send((current) => (current === "pending" ? "" : current));
      });
    return () => {
      stop = true;
      off?.();
    };
  }, [bundled]);
  return [incoming, () => send("")] as const;
}
export function Manager({
  bundled,
  preset,
  incoming,
  clear,
}: {
  bundled: boolean;
  preset: string;
  incoming: string;
  clear: () => void;
}) {
  const enter = useContext(Enter);
  const [list, update] = useState(stored);
  const [address, change] = useState(list.spaces.length ? "" : preset),
    [name, rename] = useState("");
  const [editor, edit] = useState(!list.spaces.length),
    [editing, modify] = useState<Space>(),
    [sharing, share] = useState<Space>(),
    [removing, remove] = useState<Space>();
  const [scan, show] = useState(false),
    [pending, wait] = useState(""),
    [error, fail] = useState(""),
    [retry, retryWith] = useState<Space>();
  const [review, setReview] = useState(false);
  const cancel = useRef<AbortController | null>(null);

  function save(next: List) {
    localStorage.setItem(slot, JSON.stringify(next));
    localStorage.removeItem("workspace.url");
    update(next);
  }
  function reset(item?: Space, fromInvite = false) {
    initial = false;
    cancel.current?.abort();
    wait("");
    fail("");
    show(false);
    retryWith(undefined);
    share(undefined);
    remove(undefined);
    change(item?.origin || "");
    rename(item?.name || "");
    modify(fromInvite ? undefined : item);
    edit(true);
    setReview(fromInvite);
  }
  function draft(): Space {
    const origin = normalize(address);
    return { origin, name: displayName(name, origin) };
  }
  function showError(e: unknown) {
    fail(
      typeof e === "string"
        ? e
        : e instanceof Error
          ? said(e.message)
          : t("操作失败，请重试"),
    );
  }
  async function join(item: Space, automatic = false) {
    initial = false;
    const control = new AbortController();
    cancel.current?.abort();
    cancel.current = control;
    wait(item.origin);
    fail("");
    retryWith(undefined);
    const timeout = setTimeout(() => control.abort("timeout"), 6000);
    try {
      // At start a space this client is signed in to opens even offline.
      let reachable = true;
      try {
        await probe(item.origin, control.signal);
      } catch (e) {
        const cancelled =
          control.signal.aborted && control.signal.reason !== "timeout";
        if (cancelled || !automatic || !bundled || !hasSession(item.origin))
          throw e;
        reachable = false;
      }
      if (reachable && control.signal.aborted) return;
      clearTimeout(timeout);
      const next = remember(list, item);
      const id = bundled
        ? await invoke<string>("open_workspace", { server: item.origin })
        : "";
      if (reachable && control.signal.aborted) {
        if (id) await invoke("close_workspace", { server: item.origin, id });
        return;
      }
      if (bundled && !id)
        throw Error(t("当前客户端不支持内置空间，请升级客户端"));
      save({ ...next, last: item.origin });
      edit(false);
      modify(undefined);
      if (bundled) enter({ ...item, id });
      else location.assign(item.origin);
    } catch (e) {
      if (control.signal.aborted && control.signal.reason !== "timeout") return;
      retryWith(item);
      if (automatic || control.signal.aborted || e instanceof TypeError)
        fail(
          t("{0} 暂时无法连接。请检查网络、服务地址和服务端版本。", item.name),
        );
      else showError(e);
    } finally {
      clearTimeout(timeout);
      if (control === cancel.current) wait("");
    }
  }
  useEffect(() => {
    if (!initial || incoming === "pending") return;
    initial = false;
    const target = list.spaces.find((s) => s.origin === list.last);
    // Only native clients resume a space; browsers open it by address.
    if (!bundled || !target || !list.resume || incoming) return;
    void join(target, true);
  }, [incoming]);
  useEffect(() => () => cancel.current?.abort(), []);
  useEffect(() => {
    if (!incoming || incoming === "pending") return;
    try {
      reset(parseInvitation(incoming), true);
    } catch (e) {
      reset();
      showError(e);
    }
    clear();
  }, [incoming]);
  async function commit(item: Space, connect: boolean) {
    try {
      if (!editing && list.spaces.some((s) => s.origin === item.origin)) {
        const old = list.spaces.find((s) => s.origin === item.origin)!;
        reset(old);
        fail(t("此地址已保存，请核对现有设置"));
        return;
      }
      if (connect) await join(item);
      else {
        save(remember(list, item));
        edit(false);
        fail("");
        retryWith(undefined);
      }
    } catch (e) {
      showError(e);
    }
  }
  function submit(connect: boolean) {
    try {
      void commit(draft(), connect);
    } catch (e) {
      showError(e);
    }
  }
  return (
    <article className="spaces">
      <header>
        <h2>
          <Server />
          {t("工作空间")}
        </h2>
        <div className="space-actions">
          <button
            onClick={() => {
              initial = false;
              cancel.current?.abort();
              wait("");
              show(true);
            }}
          >
            <QrCode />
            {t("扫码加入")}
          </button>
          {!editor && (
            <button onClick={() => reset()}>
              <Plus />
              {t("添加空间")}
            </button>
          )}
        </div>
      </header>
      {editor && (
        <div className="space-form">
          <small>
            {review
              ? t("请先核对邀请来源和服务器域名，确认后再连接。")
              : t("连接自托管服务器。")}
          </small>
          <div className="workspace-address">
            <label>
              <input
                aria-label={t("服务地址")}
                disabled={!!pending}
                placeholder="https://example.org"
                value={address}
                readOnly={!!editing}
                onChange={(e) => {
                  change(e.target.value);
                  fail("");
                }}
              />
            </label>
            <label>
              <input
                aria-label={t("空间名称")}
                disabled={!!pending}
                placeholder={t("空间名称（可选）")}
                maxLength={48}
                value={name}
                onChange={(e) => {
                  rename(e.target.value);
                  fail("");
                  retryWith(undefined);
                }}
              />
            </label>
          </div>
          <div className="space-actions">
            <button
              className="primary"
              disabled={!!pending}
              onClick={() => submit(true)}
            >
              {t("连接")}
              <ArrowRight />
            </button>
            <button disabled={!!pending} onClick={() => submit(false)}>
              {t("保存")}
            </button>
            {list.spaces.length > 0 && (
              <button
                onClick={() => {
                  reset();
                  edit(false);
                }}
              >
                {t("取消")}
              </button>
            )}
          </div>
        </div>
      )}
      {pending && (
        <small role="status">
          <LoaderCircle /> {t("正在连接 {0}", pending)}{" "}
          <button
            onClick={() => {
              cancel.current?.abort();
              wait("");
            }}
          >
            {t("取消")}
          </button>
        </small>
      )}
      {error && (
        <div role="alert">
          {error}
          {retry && (
            <button onClick={() => join(retry)}>{t("重试连接")}</button>
          )}
        </div>
      )}
      {list.spaces.map((s) => (
        <div className="space-row" key={s.origin}>
          <div>
            <b>{s.name}</b>
            <small>{s.origin}</small>
            {s.origin === list.last && <small>{t("上次使用")}</small>}
          </div>
          <div className="space-actions">
            <button
              aria-label={t("分享 {0}", s.name)}
              title={t("分享")}
              onClick={() => {
                initial = false;
                share(s);
              }}
            >
              <Share2 />
            </button>
            <button
              aria-label={t("编辑 {0}", s.name)}
              title={t("编辑")}
              onClick={() => reset(s)}
            >
              <Pencil />
            </button>
            <button
              aria-label={t("移除 {0}", s.name)}
              title={t("移除")}
              onClick={() => {
                initial = false;
                remove(s);
              }}
            >
              <Trash2 />
            </button>
            <button
              aria-label={t("打开 {0}", s.name)}
              disabled={!!pending}
              onClick={() => join(s)}
            >
              {t("打开")}
              <ArrowRight />
            </button>
          </div>
        </div>
      ))}
      {bundled && list.spaces.length > 0 && (
        <label className="check-line">
          <input
            type="checkbox"
            checked={list.resume}
            onChange={(e) => {
              try {
                if (!e.target.checked) {
                  initial = false;
                  cancel.current?.abort();
                  wait("");
                }
                save({ ...list, resume: e.target.checked });
              } catch (e) {
                showError(e);
              }
            }}
          />
          {t("启动时打开上次使用的空间")}
        </label>
      )}
      {sharing && <Share space={sharing} close={() => share(undefined)} />}
      {scan && (
        <Scanner accept={(s) => reset(s, true)} close={() => show(false)} />
      )}
      {removing && (
        <Overlay close={() => remove(undefined)}>
          <h2>{t("移除空间")}</h2>
          <p>
            {t(
              "将移除 {0} 的本机入口。原生客户端将清除对应登录会话，服务器数据会保留。",
              removing.name,
            )}
          </p>
          <button
            className="primary"
            onClick={async () => {
              try {
                cancel.current?.abort();
                if (bundled)
                  await invoke("close_workspace", {
                    server: removing.origin,
                    forget: true,
                  });
                const spaces = list.spaces.filter(
                  (s) => s.origin !== removing.origin,
                );
                save({
                  ...list,
                  spaces,
                  last: list.last === removing.origin ? "" : list.last,
                });
                reset();
                edit(!spaces.length);
              } catch (e) {
                remove(undefined);
                showError(e);
              }
            }}
          >
            {t("确认移除")}
          </button>
        </Overlay>
      )}
    </article>
  );
}
