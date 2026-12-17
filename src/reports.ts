import type { ReportKind } from "./types";

/// Описание ИИ-отчёта для интерфейса. Набор выстроен по задачам без
/// пересечений: «что решили» (Итоги), «кому что делать» (Задачи), «как шёл
/// разговор» (Разбор), «весь текст начисто» (Чистовой), «отправить
/// участникам» (Письмо).
export interface ReportMeta {
  title: string;
  /// Одна строка: что получится и когда это нужно.
  what: string;
  /// Надпись на кнопке во время генерации.
  busy: string;
}

export const REPORT_META: Record<ReportKind, ReportMeta> = {
  summary: {
    title: "Итоги встречи",
    what: "Суть, главное, решения, задачи и открытые вопросы.",
    busy: "Подвожу итоги…",
  },
  tasks: {
    title: "Задачи",
    what: "Что сделать, кто отвечает, к какому сроку.",
    busy: "Ищу задачи…",
  },
  analysis: {
    title: "Разбор разговора",
    what: "Позиции сторон, аргументы, тон, риски и рекомендации.",
    busy: "Разбираю…",
  },
  literary: {
    title: "Чистовой текст",
    what: "Весь разговор связным текстом, без повторов и оговорок.",
    busy: "Пишу текст…",
  },
  agent: {
    title: "Инструкция для ИИ",
    what: "Задание для ИИ-агента: вставьте в Claude, Cursor или ChatGPT.",
    busy: "Пишу инструкцию…",
  },
  followup: {
    title: "Письмо по итогам",
    what: "Готовое письмо участникам: договорённости и следующие шаги.",
    busy: "Пишу письмо…",
  },
  brief: {
    title: "Краткое резюме",
    what: "Прежний формат (заменён «Итогами встречи»).",
    busy: "…",
  },
};

/// Порядок показа и экспорта. `brief` — в конце (устаревший, только показ).
export const REPORT_ORDER: ReportKind[] = [
  "summary",
  "tasks",
  "analysis",
  "literary",
  "followup",
  "agent",
  "brief",
];

/// Отчёты, которые можно создать (кнопки-пресеты).
export const PRESETS: ReportKind[] = [
  "summary",
  "tasks",
  "analysis",
  "literary",
  "followup",
  "agent",
];

/// Событие «отчёты встречи обновились» (напр. авто-итоги после расшифровки).
export const REPORTS_EVENT = "memiro-reports-updated";
/// Событие «ИИ работает в фоне над встречей» — detail: { id, busy, label? }.
export const AI_AUTO_EVENT = "memiro-ai-auto";

export interface AiAutoDetail {
  id: string;
  busy: boolean;
  label?: string;
  error?: string;
}

/// Идущая сейчас фоновая работа ИИ по встречам: панель, открывшаяся уже после
/// события «занят» (первая расшифровка, медленный сервер), видит её при монтировании.
const autoBusy = new Map<string, AiAutoDetail>();
/// Последняя ошибка фонового ИИ, пока её не показали: встреча могла быть
/// закрыта, когда сервер не ответил.
const autoErrors = new Map<string, string>();

export function setAutoAiState(d: AiAutoDetail): void {
  if (d.busy) autoBusy.set(d.id, d);
  else autoBusy.delete(d.id);
  if (d.error) autoErrors.set(d.id, d.error);
  else autoErrors.delete(d.id);
}

/// Ошибка фонового ИИ по встрече (один раз: показанная больше не всплывает).
export function takeAutoAiError(id: string): string {
  const e = autoErrors.get(id) ?? "";
  autoErrors.delete(id);
  return e;
}

export function autoAiState(id: string): AiAutoDetail | null {
  return autoBusy.get(id) ?? null;
}
