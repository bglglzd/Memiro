/// Список встреч: папки и объединение записей — чистая логика.

import type { Collection, Meeting } from "./types";

export interface FolderGroup {
  collection: Collection;
  meetings: Meeting[];
}

/// Встречи по папкам (папки — по имени) и вне папок; порядок встреч внутри —
/// как в исходном списке. Встреча из несуществующей папки — вне папок.
export function groupMeetings(
  meetings: Meeting[],
  collections: Collection[],
): { folders: FolderGroup[]; loose: Meeting[] } {
  const known = new Set(collections.map((c) => c.id));
  const folders = [...collections]
    .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    .map((collection) => ({ collection, meetings: meetings.filter((m) => m.collection === collection.id) }));
  const loose = meetings.filter((m) => !m.collection || !known.has(m.collection));
  return { folders, loose };
}

/// Порядок склейки: как выбирали (1, 2, 3…) или по времени записи (ранние раньше).
export function mergeOrder(selected: string[], meetings: Meeting[], byTime: boolean): string[] {
  if (!byTime) return [...selected];
  const at = new Map(meetings.map((m) => [m.id, m.created_at]));
  return [...selected].sort((a, b) => (at.get(a) ?? "").localeCompare(at.get(b) ?? ""));
}

/// Переключает запись в выборе (порядок нажатия сохраняется).
export function toggleSelected(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 24 * 3600 * 1000;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/// Сколько календарных дней назад (0 — сегодня; будущее — тоже 0).
function daysAgo(d: Date, now: Date): number {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(d)) / DAY));
}

/// Заголовок группы в списке: «Сегодня», «Вчера», «Последние 7 дней», дальше —
/// месяц («Ноябрь», для прошлых лет — «Ноябрь 2025»).
export function dateGroupLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Без даты";
  const n = daysAgo(d, now);
  if (n === 0) return "Сегодня";
  if (n === 1) return "Вчера";
  if (n <= 7) return "Последние 7 дней";
  const month = capital(d.toLocaleDateString("ru-RU", { month: "long" }));
  return d.getFullYear() === now.getFullYear() ? month : `${month} ${d.getFullYear()}`;
}

/// Встречи по датам; порядок групп и встреч — как в списке.
export function groupByDate(meetings: Meeting[], now: Date = new Date()): { label: string; meetings: Meeting[] }[] {
  const out: { label: string; meetings: Meeting[] }[] = [];
  for (const m of meetings) {
    const label = dateGroupLabel(m.created_at, now);
    const group = out.find((g) => g.label === label);
    if (group) group.meetings.push(m);
    else out.push({ label, meetings: [m] });
  }
  return out;
}

/// Когда была встреча — коротко, для строки списка: время сегодня и вчера,
/// иначе дата. В папке (`inFolder`) нет заголовков «Вчера», поэтому время —
/// только у сегодняшних.
export function whenLabel(iso: string, inFolder = false, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (daysAgo(d, now) <= (inFolder ? 0 : 1)) {
    return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "2-digit";
  return d.toLocaleDateString("ru-RU", opts).replace(/\./g, "").replace(/ г$/, "");
}

/// Дата и время встречи в шапке: «11 декабря, 11:00» (год — если не текущий).
export function longDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  const day = d.toLocaleDateString("ru-RU", opts);
  return `${day}, ${d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
}

/// Вторая строка в списке: первая строка заметки, иначе тема, иначе участники.
export function meetingGist(m: Meeting): string {
  const note = (m.notes ?? "").split("\n").find((l) => l.trim()) ?? "";
  return note.trim() || m.topic.trim() || m.participants.trim();
}
