import { platform } from "./platform";

export type Theme = "dark" | "light";

/// Выбор в настройках: своя тема или как в системе.
export type ThemePref = Theme | "system";

const KEY = "3uxo.theme";

/// Что выбрал пользователь; ничего не выбирал — «как в системе».
export function getThemePref(): ThemePref {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* ignore */
  }
  return "system";
}

/// Текущая тема: сохранённая пользователем или системная по умолчанию.
export function getTheme(): Theme {
  const pref = getThemePref();
  return pref !== "system" ? pref : systemTheme();
}

function systemTheme(): Theme {
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }
  return "dark";
}

/// На Linux у окна нет «следовать за системой»: `null` там просто включает
/// светлую тему (tao), и webview начинает считать светлой систему. Поэтому
/// системную тему помним сами, а окно без нужды не трогаем.
let linuxSystem: Theme | null = null;
let linuxForced = false;

function windowTheme(theme: Theme): Theme | null | undefined {
  const system = getThemePref() === "system";
  if (platform !== "linux") return system ? null : theme;
  if (system && !linuxForced) return undefined;
  linuxForced = true;
  return theme;
}

/// Применяет тему к документу (через data-theme на <html>) и к окну.
export function applyTheme(theme: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  const win = windowTheme(theme);
  if (win !== undefined) void syncWindowTheme(win);
}

/// Тема нативного окна = тема приложения. На macOS от неё зависит материал
/// вибрации под полупрозрачной боковой панелью (иначе он берётся из системы:
/// тёмная тема приложения при светлой системе давала светло-серую панель), на
/// Windows — цвет заголовка окна. `null` — окно следует за системой (иначе
/// webview перестал бы замечать смену системной темы). Вне Tauri — ничего.
async function syncWindowTheme(theme: Theme | null): Promise<void> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTheme(theme);
  } catch {
    /* нет окна/прав — оставляем системную тему */
  }
}

/// Сохраняет выбор и применяет его.
export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* ignore */
  }
  applyTheme(theme);
}

/// Выбор из настроек; «как в системе» — забыть свою тему.
export function setThemePref(pref: ThemePref): void {
  if (pref !== "system") {
    setTheme(pref);
    return;
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  applyTheme((linuxForced && linuxSystem) || getTheme());
}

/// Инициализация при старте (до рендера, чтобы не было вспышки). Пока выбрано
/// «как в системе», смена системной темы подхватывается сразу.
export function initTheme(): Theme {
  const t = getTheme();
  // До первой смены темы окна webview сообщает настоящую системную.
  if (platform === "linux") linuxSystem = systemTheme();
  applyTheme(t);
  if (typeof window !== "undefined" && window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => {
      if (!linuxForced) linuxSystem = systemTheme();
      if (getThemePref() === "system") applyTheme(getTheme());
    });
  }
  return t;
}
