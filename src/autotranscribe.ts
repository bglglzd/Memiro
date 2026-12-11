import type { Meeting } from "./types";

/// Записи короче этого не расшифровываем сами (случайный старт/стоп).
export const MIN_AUTO_SECS = 3;

/// Записи, которые нужно расшифровать сразу после остановки: сделаны в этой
/// сессии приложения (`since`, мс), ещё не расшифрованы и не запускались.
/// Старые нерасшифрованные встречи не трогаем — их запускают вручную.
export function pickNewRecordings(meetings: Meeting[], since: number, started: ReadonlySet<string>): Meeting[] {
  return meetings
    .filter(
      (m) =>
        m.status === "recorded" &&
        (m.source ?? "recorded") === "recorded" &&
        m.duration_secs >= MIN_AUTO_SECS &&
        !started.has(m.id) &&
        Date.parse(m.created_at) >= since,
    )
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/// Число голосов, выбранное для встречи (`3uxo.speakers.<id>`); null — авто.
export function speakerPref(id: string): number | null {
  const v = localStorage.getItem(`3uxo.speakers.${id}`);
  const n = v && v !== "auto" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/// Название, которое бэкенд даёт новой записи.
export const DEFAULT_TITLE = "Новая встреча";

/// Что нужно привести в порядок: записи без расшифровки и расшифрованные
/// встречи без названия (название не правили вручную и ИИ его не ставил).
/// `nameLater` — нерасшифрованные без названия: их назовут после расшифровки.
export function tidyTargets(
  meetings: Meeting[],
  titleIsAuto: (id: string) => boolean,
): { transcribe: Meeting[]; name: Meeting[]; nameLater: Meeting[] } {
  const untitled = (m: Meeting) => (m.title.trim() === "" || m.title.trim() === DEFAULT_TITLE) && titleIsAuto(m.id);
  const transcribe = meetings.filter((m) => m.status === "recorded" && m.duration_secs >= MIN_AUTO_SECS);
  return {
    transcribe,
    name: meetings.filter((m) => m.status === "transcribed" && untitled(m)),
    nameLater: transcribe.filter(untitled),
  };
}
