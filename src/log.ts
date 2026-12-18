import { sanitize } from "./bugreport";

type Level = "info" | "error";

interface Entry {
  t: string;
  level: Level;
  msg: string;
}

const MAX = 500;
const entries: Entry[] = [];
let appInfo = "";

function stamp(): string {
  return new Date().toISOString();
}

export function setAppInfo(info: string): void {
  appInfo = info;
}

function stringifyErr(e: unknown): string {
  if (e instanceof Error) return e.stack || `${e.name}: ${e.message}`;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

export function log(level: Level, msg: string): void {
  entries.push({ t: stamp(), level, msg });
  if (entries.length > MAX) entries.shift();
  if (level === "error") persist(msg);
}

/// Что из ошибки можно писать на диск: тело ответа ИИ-сервера («HTTP 400:
/// …») бывает эхом присланного текста встречи — оставляем только код; пути с
/// именем пользователя, ключи и адреса убирает `sanitize`.
export function persistable(msg: string): string {
  return sanitize(msg.replace(/HTTP (\d{3}): [\s\S]*/g, "HTTP $1 (ответ сервера не сохраняется)"));
}

/// Ошибки дублируются в бэкенд-лог (`3uxo.log`): в памяти они пропадают при
/// перезапуске, а по логу их можно разобрать потом.
function persist(msg: string): void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("log_frontend", { msg: persistable(msg) }))
    .catch(() => {});
}

export function logInfo(msg: string): void {
  log("info", msg);
}

/// Шаг фоновой работы, который нужен в `3uxo.log` и при успехе: по таким
/// строкам видно, где остановилась цепочка (например, ИИ после расшифровки).
/// Только id и флаги — текст встречи сюда не писать.
export function logTrail(msg: string): void {
  log("info", msg);
  persist(msg);
}

export function logError(context: string, e: unknown): void {
  log("error", `${context}: ${stringifyErr(e)}`);
}

/// Полный текст лога с шапкой (версия, окружение) — для отправки в баг-репорт.
export function getLogText(): string {
  const header = [
    "=== Memiro AI diagnostics ===",
    `time: ${stamp()}`,
    `env: ${appInfo || (typeof navigator !== "undefined" ? navigator.userAgent : "")}`,
    `entries: ${entries.length}`,
  ].join("\n");
  const body = entries
    .map((e) => `[${e.t}] ${e.level.toUpperCase()} ${e.msg}`)
    .join("\n");
  return `${header}\n\n${body}\n`;
}

export function clearLog(): void {
  entries.length = 0;
}
