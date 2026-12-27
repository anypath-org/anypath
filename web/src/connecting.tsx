import { t } from "./i18n";
import { useEffect, useState } from "react";
import logo from "./anypath.svg";

// Shown while a space opens. Most openings are quick, so text and actions
// only appear once it takes long or fails; the logo never moves.
export function Connecting({
  name,
  failure,
  retry,
  leave,
  drag,
}: {
  name: string;
  failure?: string;
  retry?: () => void;
  leave?: () => void;
  drag?: string;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (failure) return;
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [failure]);
  return (
    <div className="login connecting" data-tauri-drag-region={drag}>
      <img src={logo} alt="" />
      <h1>{name}</h1>
      {failure ? (
        <p role="alert">{failure}</p>
      ) : (
        <>
          <div
            className="progress"
            role="progressbar"
            aria-label={t("正在连接")}
          />
          <p role="status">{slow && t("连接时间较长，请稍候")}</p>
        </>
      )}
      <footer>
        {failure && retry && (
          <button className="primary" onClick={retry}>
            {t("重试")}
          </button>
        )}
        {(failure || slow) && leave && (
          <button onClick={leave}>{t("切换空间")}</button>
        )}
      </footer>
    </div>
  );
}
