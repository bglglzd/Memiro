import { useEffect, useState } from "react";
import { api } from "./api";
import { platform } from "./platform";

/// Linux в сеансе Wayland: глобальное сочетание регистрируется только через
/// X11 и из окон Wayland не срабатывает — интерфейс не должен его обещать.
export function useHotkeyLimited(): boolean {
  const [limited, setLimited] = useState(false);
  useEffect(() => {
    if (platform !== "linux") return;
    let alive = true;
    // Ошибка запроса — прежние подписи.
    void (async () => {
      try {
        const info = await api.systemInfo();
        if (alive) setLimited(info.wayland === true);
      } catch {
        /* нет ответа — не мешаем интерфейсу */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return limited;
}
