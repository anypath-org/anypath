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
  className,
}: {
  children: React.ReactNode;
  close: () => void;
  label?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // Without a field to type in, focus rests on the dialog itself rather
    // than ringing the close button.
    (d.querySelector("input") ?? d).focus();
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
        <button className="close" onClick={close} aria-label="关闭">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
