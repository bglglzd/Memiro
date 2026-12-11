import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Props {
  /// Кнопка, открывшая меню: под ней (или над ней) оно и появляется.
  anchor: HTMLElement | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
}

const GAP = 6;
const EDGE = 8;

/// Всплывающее меню — порталом в body: список и лента прокручиваются и
/// обрезали бы его. Закрывается кликом мимо, Esc и прокруткой под ним; стрелки
/// ходят по пунктам.
export function Menu({ anchor, label, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const below = a.bottom + GAP;
      const top = below + h > window.innerHeight - EDGE ? Math.max(EDGE, Math.min(a.top - GAP - h, window.innerHeight - EDGE - h)) : below;
      const left = Math.max(EDGE, Math.min(a.right - w, window.innerWidth - w - EDGE));
      setPos((p) => (p && p.top === top && p.left === left ? p : { top, left }));
    };
    place();
    // Содержимое сменилось (подменю) — высота другая.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchor]);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const inMenu = (t: EventTarget | null) => !!ref.current?.contains(t as Node);
    const onDown = (e: MouseEvent) => {
      // Клик по самой кнопке обрабатывает она: иначе меню тут же открылось бы снова.
      if (!inMenu(e.target) && !anchor?.contains(e.target as Node)) close.current();
    };
    const onWheel = (e: WheelEvent) => {
      if (!inMenu(e.target)) close.current();
    };
    const onResize = () => close.current();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
    };
  }, [anchor]);

  // Пункт под фокусом исчез (открыли подменю) — фокус возвращаем меню, иначе
  // Esc и стрелки до него не доходят.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mo = new MutationObserver(() => {
      if (document.activeElement === document.body) el.focus({ preventScroll: true });
    });
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      anchor?.focus();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []);
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
    items[next].focus();
  };

  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos || !anchor ? "visible" : "hidden" }}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

export function MenuItem({
  icon: Icon,
  children,
  hint,
  onSelect,
  danger = false,
  disabled = false,
  submenu = false,
  checked,
  title,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  /// Текущее значение справа («Русский»).
  hint?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /// Пункт открывает подменю.
  submenu?: boolean;
  /// Пункт-выбор: отмечен или нет.
  checked?: boolean;
  title?: string;
}) {
  const radio = checked !== undefined;
  return (
    <button
      type="button"
      role={radio ? "menuitemradio" : "menuitem"}
      aria-checked={radio ? checked : undefined}
      aria-haspopup={submenu ? "menu" : undefined}
      className={danger ? "menu-item danger" : "menu-item"}
      disabled={disabled}
      title={title}
      onClick={onSelect}
    >
      {Icon && <Icon aria-hidden="true" />}
      <span className="menu-label">{children}</span>
      {hint && <span className="menu-hint">{hint}</span>}
      {submenu && <ChevronRight className="menu-chev" aria-hidden="true" />}
      {checked && <Check className="menu-chev" aria-hidden="true" />}
    </button>
  );
}

export function MenuSeparator() {
  return <hr className="menu-sep" />;
}

/// Заголовок подменю — возврат к основным пунктам.
export function MenuBack({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  return (
    <button type="button" role="menuitem" className="menu-item menu-back" onClick={onSelect}>
      <ChevronLeft aria-hidden="true" />
      <span className="menu-label">{children}</span>
    </button>
  );
}
