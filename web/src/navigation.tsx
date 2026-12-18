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
}: {
  children: React.ReactNode;
  close: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector("input")?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog">
        <button className="close" onClick={close} aria-label="关闭">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
