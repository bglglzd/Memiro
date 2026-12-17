import type { Meeting } from "./types";
import { api } from "./api";
import { getSettings, isAiConfigured } from "./settings";
import { getLabels } from "./labels";
import { meetingContext } from "./speakers";
import { AI_AUTO_EVENT, REPORTS_EVENT, setAutoAiState } from "./reports";
import type { AiAutoDetail } from "./reports";
import { logError, logTrail } from "./log";

function signal(detail: AiAutoDetail) {
  setAutoAiState(detail);
  window.dispatchEvent(new CustomEvent(AI_AUTO_EVENT, { detail }));
}

/// Можно ли заменить заголовок автоматически: пользователь его не правил и
/// авто-заголовок ещё не ставился.
export function titleIsAuto(meetingId: string): boolean {
  return (
    localStorage.getItem(`3uxo.titleEdited.${meetingId}`) !== "1" &&
    localStorage.getItem(`3uxo.autotitle.${meetingId}`) !== "1"
  );
}

/// ИИ после расшифровки (если ключ настроен): заголовок/участники/тема и
/// «Итоги встречи». Всё в фоне; ошибки не мешают расшифровке. Возвращает
/// true, если метаданные встречи изменились.
/// Заголовок/итоги по встрече идут по очереди: «Назвать» или новая расшифровка
/// во время медленного ответа ждут его, а не шлют такой же запрос параллельно
/// (после него повторный запуск видит готовое и ничего не дублирует).
const aiQueue = new Map<string, Promise<boolean>>();

export function runAutoAi(meeting: Meeting): Promise<boolean> {
  const prev = aiQueue.get(meeting.id);
  if (prev) logTrail(`auto ai ${meeting.id}: queued after the pending run`);
  // В очереди — свежие данные встречи: предыдущий запуск или человек могли
  // поменять название и участников.
  const fresh = () => api.getMeeting(meeting.id).catch(() => meeting);
  const run = prev
    ? prev.catch(() => false).then(fresh).then((m) => autoAiOnce(m ?? meeting))
    : autoAiOnce(meeting);
  aiQueue.set(meeting.id, run);
  void run.finally(() => {
    if (aiQueue.get(meeting.id) === run) aiQueue.delete(meeting.id);
  });
  return run;
}

async function autoAiOnce(meeting: Meeting): Promise<boolean> {
  const s = getSettings();
  const tag = `auto ai ${meeting.id}`;
  if (!isAiConfigured(s)) {
    logTrail(`${tag}: skipped, AI not configured`);
    return false;
  }
  const wantTitle = s.aiAuto.title && titleIsAuto(meeting.id);
  let wantSummary = s.aiAuto.summary;
  if (!wantTitle && !wantSummary) {
    logTrail(`${tag}: skipped (title setting=${s.aiAuto.title}, summary setting=${s.aiAuto.summary})`);
    return false;
  }
  logTrail(`${tag}: start (title=${wantTitle}, summary=${wantSummary})`);

  const ctx = meetingContext(meeting, getLabels(meeting.id));
  let changed = false;
  try {
    if (wantTitle) {
      signal({ id: meeting.id, op: "ai", busy: true, label: "Придумываю заголовок…" });
      const m = await api.suggestMeta(meeting.id, s.ai, ctx);
      if (m.title) {
        await api.updateMeetingMeta(
          meeting.id,
          m.title,
          meeting.participants || m.participants,
          meeting.topic || m.topic,
        );
        localStorage.setItem(`3uxo.autotitle.${meeting.id}`, "1");
        ctx.title = m.title;
        if (!ctx.participants) ctx.participants = m.participants;
        changed = true;
        logTrail(`${tag}: title set`);
      } else {
        logTrail(`${tag}: no title in AI answer`);
      }
    }
    if (wantSummary) {
      const existing = await api.getReports(meeting.id).catch(() => ({}));
      wantSummary = !("summary" in existing);
      if (!wantSummary) logTrail(`${tag}: summary already exists`);
    }
    if (wantSummary) {
      signal({ id: meeting.id, op: "ai", busy: true, label: "Подвожу итоги встречи…" });
      await api.generateReport(meeting.id, "summary", s.ai, ctx);
      window.dispatchEvent(new CustomEvent(REPORTS_EVENT, { detail: { id: meeting.id } }));
      logTrail(`${tag}: summary done`);
    }
    signal({ id: meeting.id, op: "ai", busy: false });
  } catch (e) {
    logError(tag, e);
    signal({ id: meeting.id, op: "ai", busy: false, error: `ИИ после расшифровки: ${String(e)}` });
  }
  return changed;
}

/// Событие «расшифровка встречи изменилась» (ИИ-корректура) — detail: { id, changed }.
export const TRANSCRIPT_EVENT = "memiro-transcript-changed";

/// ИИ-корректура расшифровки (только текст, через ключ пользователя):
/// исправляет неверно услышанные слова, термины и пунктуацию. Сама — только
/// если включена в настройках (по умолчанию выкл.), кнопкой ✨ — всегда.
/// Возвращает число исправленных реплик (или null, если не запускалась).
export async function runAutoCorrect(meetingId: string, force = false): Promise<number | null> {
  const s = getSettings();
  if (!isAiConfigured(s)) return null;
  if (!force && s.aiAuto.correct !== true) return null;
  signal({ id: meetingId, op: "correct", busy: true, label: "Исправляю ошибки распознавания…" });
  try {
    const glossary = [s.whisper.vocabulary, s.whisper.learned]
      .map((v) => v?.trim())
      .filter(Boolean)
      .join("\n");
    const r = await api.aiCorrectTranscript(meetingId, s.ai, glossary);
    signal({ id: meetingId, op: "correct", busy: false });
    window.dispatchEvent(new CustomEvent(TRANSCRIPT_EVENT, { detail: { id: meetingId, changed: r.changed } }));
    return r.changed;
  } catch (e) {
    logError("ai correct", e);
    signal({ id: meetingId, op: "correct", busy: false, error: `ИИ-правка расшифровки: ${String(e)}` });
    return null;
  }
}
