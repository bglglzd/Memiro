import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/// Переключатель в строке настроек.
export function Switch({
  on,
  onChange,
  label,
  disabled = false,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={on ? "switch on" : "switch"}
      onClick={() => onChange(!on)}
    >
      <span className="switch-knob" />
    </button>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
  disabled?: boolean;
}

/// Сегментированный переключатель: вкладки (`role="tablist"`) или выбор
/// одного значения (`role="radiogroup"`).
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  role = "radiogroup",
  disabled = false,
  className = "",
}: {
  label: string;
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  role?: "radiogroup" | "tablist";
  disabled?: boolean;
  className?: string;
}) {
  const tabs = role === "tablist";
  return (
    <div className={`seg ${className}`.trim()} role={role} aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role={tabs ? "tab" : "radio"}
            {...(tabs ? { "aria-selected": on } : { "aria-checked": on })}
            className={on ? "on" : undefined}
            disabled={disabled || o.disabled}
            title={o.title}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/// Группа строк: заголовок, карточка со строками, пояснение под ней.
export function Group({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      {title && <h3 className="group-title">{title}</h3>}
      <div className="grp">{children}</div>
      {foot && <p className="foot">{foot}</p>}
    </section>
  );
}

/// Строка группы: название и пояснение слева, элемент управления справа.
/// `stack` — элемент управления под названием, на всю ширину.
export function Cell({
  title,
  sub,
  children,
  htmlFor,
  stack = false,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  htmlFor?: string;
  stack?: boolean;
}) {
  const Title = htmlFor ? "label" : "span";
  return (
    <div className={stack ? "cell stack" : "cell"}>
      <div className="cell-text">
        <Title className="cell-title" {...(htmlFor ? { htmlFor } : {})}>
          {title}
        </Title>
        {sub && <span className="cell-sub">{sub}</span>}
      </div>
      {children && <div className="cell-end">{children}</div>}
    </div>
  );
}

/// Лист поверх окна: затемнение, Esc и клик мимо закрывают.
export function Sheet({
  label,
  className = "",
  onClose,
  children,
}: {
  label: string;
  className?: string;
  /// Нет — лист закрывается только своими кнопками.
  onClose?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // Фокус — внутрь листа (если поле с autoFocus его ещё не забрало).
    const back = document.activeElement as HTMLElement | null;
    const inside = ref.current?.contains(document.activeElement);
    if (!inside) ref.current?.querySelector<HTMLElement>(".modal")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !close.current) return;
      // Листы открываются один над другим: Esc закрывает верхний.
      const all = document.querySelectorAll(".overlay");
      if (all[all.length - 1] !== ref.current) return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (!inside) back?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div
      className="overlay"
      ref={ref}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
