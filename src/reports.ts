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
  /// Какая фоновая операция: "ai" — заголовок/итоги, "correct" — правка текста.
  op?: string;
}

/// Идущая сейчас фоновая работа ИИ по встречам (по операциям: правка текста и
/// заголовок/итоги идут параллельно): панель, открывшаяся уже после события
/// «занят» (первая расшифровка, медленный сервер), видит её при монтировании.
const autoBusy = new Map<string, AiAutoDetail>();
/// Последняя ошибка фонового ИИ по операции: встреча могла быть закрыта, когда
/// сервер не ответил. Держится до следующего запуска той же операции.
const autoErrors = new Map<string, string>();
const opKey = (d: AiAutoDetail) => `${d.id}\u0000${d.op ?? ""}`;

export function setAutoAiState(d: AiAutoDetail): void {
  const k = opKey(d);
  if (d.busy) {
    autoBusy.set(k, d);
    autoErrors.delete(k);
  } else autoBusy.delete(k);
  if (d.error) autoErrors.set(k, d.error);
}

/// Ручной запрос к ИИ по встрече прошёл: прежняя ошибка фонового ИИ
/// (заголовок/итоги) больше не актуальна — убрать её и с экрана встречи.
export function clearAutoAiError(id: string, op = "ai"): void {
  if (autoErrors.delete(`${id}\u0000${op}`)) {
    window.dispatchEvent(new CustomEvent(AI_AUTO_EVENT, { detail: { id, op, busy: false } }));
  }
}

/// Ошибки фонового ИИ по встрече, которые ещё актуальны (без удаления: экран
/// встречи может смонтироваться повторно).
export function autoAiError(id: string): string {
  const out: string[] = [];
  for (const [k, e] of autoErrors) if (k.startsWith(`${id}\u0000`)) out.push(e);
  return out.join("\n");
}

/// Идёт ли сейчас фоновый ИИ по встрече (последняя начатая из идущих операций).
export function autoAiState(id: string): AiAutoDetail | null {
  let last: AiAutoDetail | null = null;
  for (const [k, d] of autoBusy) if (k.startsWith(`${id}\u0000`)) last = d;
  return last;
}
