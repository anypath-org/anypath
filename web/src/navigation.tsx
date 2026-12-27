import { t } from "./i18n";
import logo from "./anypath.svg";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
export type { Page } from "./platform/modules";
export const brand = (
  <strong className="brand">
    <img src={logo} alt="" />
    <span>AnyPath</span>
  </strong>
);
export function Overlay({
  children,
  close,
  label,
  closeLabel = t("关闭"),
  className,
}: {
  children: React.ReactNode;
  close: () => void;
  label?: string;
  closeLabel?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // Without a field to type in, focus rests on the dialog itself rather
    // than ringing the close button.
    (d.querySelector<HTMLElement>("input:not([type=radio])") ?? d).focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={className}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog">
        <button className="close" onClick={close} aria-label={closeLabel}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
