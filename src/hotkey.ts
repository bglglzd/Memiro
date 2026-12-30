import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { platform } from "./platform";
import type { HotkeyStatus } from "./types";
import { getSettings } from "./settings";

const GLOBAL: HotkeyStatus = { mode: "global", portal: "unknown", trigger: null };

/// Кто ловит клавишу записи. Windows, Mac и X11 — система, из любого окна.
/// Linux в сеансе Wayland — само окно Memiro либо портал рабочего стола.
export function useHotkeyStatus(): HotkeyStatus {
  const [status, setStatus] = useState<HotkeyStatus>(GLOBAL);
  useEffect(() => {
    if (platform !== "linux") return;
    let alive = true;
    let off: (() => void) | undefined;
    // Ошибка запроса — прежние подписи.
    void (async () => {
      try {
        const un = await listen<HotkeyStatus>("hotkey-changed", (e) => setStatus(e.payload));
        if (!alive) return un();
        off = un;
        const s = await api.hotkeyStatus();
        if (alive && s) setStatus(s);
      } catch {
        /* нет ответа — не мешаем интерфейсу */
      }
    })();
    return () => {
      alive = false;
      off?.();
    };
  }, []);
  return status;
}

/// Переводит event.code в токен акселератора Tauri (или null, если клавиша не
/// подходит для хоткея).
export function codeToToken(code: string): string | null {
  const m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  const d = /^Digit([0-9])$/.exec(code);
  if (d) return d[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code; // F1..F24
  const map: Record<string, string> = {
    Space: "Space",
    Enter: "Enter",
    Tab: "Tab",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    Insert: "Insert",
    Delete: "Delete",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
  };
  return map[code] ?? null;
}

type Keys = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

/// То ли это сочетание (по физической клавише — раскладка не важна).
export function matchesAccel(e: Keys, accelerator: string): boolean {
  const parts = accelerator.split("+").filter(Boolean);
  const key = parts.pop();
  return (
    !!key &&
    codeToToken(e.code) === key &&
    e.ctrlKey === parts.includes("Ctrl") &&
    e.shiftKey === parts.includes("Shift") &&
    e.altKey === parts.includes("Alt") &&
    e.metaKey === parts.includes("Super")
  );
}

/// Режим «window»: клавишу ловит окно Memiro. Слушаем на всплытии — выбор
/// нового сочетания в настройках (`HotkeyCapture`) перехватывает нажатие раньше.
export function useWindowHotkey(): void {
  const { mode } = useHotkeyStatus();
  useEffect(() => {
    if (mode !== "window") return;
    const onKey = (e: KeyboardEvent) => {
      if (!matchesAccel(e, getSettings().hotkey)) return;
      e.preventDefault();
      if (!e.repeat) void api.hotkeyPressed().catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);
}
