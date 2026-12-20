import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

// Building blocks of the settings page: a titled group holds a card of rows.
export function Group({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="set-group">
      <h2>
        {title}
        {hint && <small>{hint}</small>}
      </h2>
      <div className="set-card">{children}</div>
    </section>
  );
}

// A setting with its control on the right.
export function Row({
  title,
  hint,
  children,
  className,
}: {
  title: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={"set-row" + (className ? " " + className : "")}>
      <div className="set-text">
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

// A row that opens its form below. Its name is the title alone; the hint and
// current value describe it.
export function Expand({
  title,
  hint,
  value,
  open: initial = false,
  danger,
  children,
}: {
  title: string;
  hint?: string;
  value?: string;
  open?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  const [open, toggle] = useState(initial);
  const id = useId();
  return (
    <>
      <button
        className={"set-row set-expand" + (danger ? " danger" : "")}
        aria-expanded={open}
        aria-controls={id + "panel"}
        aria-labelledby={id + "title"}
        aria-describedby={id + "hint " + id + "value"}
        onClick={() => toggle(!open)}
      >
        <span className="set-text">
          <b id={id + "title"}>{title}</b>
          {hint && <small id={id + "hint"}>{hint}</small>}
        </span>
        {value && (
          <span className="set-value" id={id + "value"}>
            {value}
          </span>
        )}
        <ChevronRight />
      </button>
      {open && (
        <div className="set-panel" id={id + "panel"}>
          {children}
        </div>
      )}
    </>
  );
}
