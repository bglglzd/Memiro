import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowUp,
  Bot,
  ChevronLeft,
  ChevronRight,
  FileText,
  Heading,
  ListChecks,
  Mail,
  MessagesSquare,
  PencilLine,
  RefreshCw,
  ScrollText,
  Sparkles,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Meeting, ReportKind } from "../types";
import type { SpeakerLabels } from "../labels";
import { api } from "../api";
import { getSettings, isAiConfigured } from "../settings";
import { stripMarkdown } from "../export";
import { meetingContext } from "../speakers";
import { AI_AUTO_EVENT, PRESETS, REPORT_META, REPORT_ORDER, autoAiState, clearAutoAiError } from "../reports";
import type { AiAutoDetail } from "../reports";
import { Markdown } from "./Markdown";
import { openBugReport } from "../bugreport";
import { CopyButton } from "./CopyButton";
import { openSettings } from "../navigation";
import { Group } from "./ui";

const ICONS: Record<ReportKind, LucideIcon> = {
  summary: Sparkles,
  tasks: ListChecks,
  analysis: MessagesSquare,
  literary: FileText,
  followup: Mail,
  agent: Bot,
  brief: ScrollText,
};

interface Props {
  meeting: Meeting;
  labels: SpeakerLabels;
  /// Есть ли расшифровка (без неё ИИ работать не с чем).
  hasTranscript: boolean;
  reports: Partial<Record<ReportKind, string>>;
  onReport: (kind: ReportKind, text: string) => void;
  onMetaSaved: () => void;
  /// Открытый отчёт; «Итоги» — главный экран вкладки.
  kind: ReportKind;
  onKind: (kind: ReportKind) => void;
  /// Заметки к встрече — под итогами.
  notes?: ReactNode;
}

/// Вкладка «Итоги»: главный отчёт, остальные — списком (открыть или создать),
/// внизу — вопрос по встрече.
export function AiPanel({ meeting, labels, hasTranscript, reports, onReport, onMetaSaved, kind, onKind, notes }: Props) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [editKind, setEditKind] = useState<ReportKind | null>(null);
  const [draft, setDraft] = useState("");
  const [editBase, setEditBase] = useState("");
  // Пока правят другой отчёт, готовый отчёт сам не открывается.
  const editRef = useRef(editKind);
  editRef.current = editKind;
  const [saving, setSaving] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Другой отчёт — с начала страницы.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [kind, meeting.id]);
  // Фоновая работа ИИ после расшифровки (авто-заголовок/итоги).
  const [auto, setAuto] = useState<AiAutoDetail | null>(() => autoAiState(meeting.id));
  const configured = isAiConfigured(getSettings());

  useEffect(() => {
    setAnswer("");
    setEditKind(null);
    setError("");
    setAuto(autoAiState(meeting.id));
  }, [meeting.id]);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<AiAutoDetail>).detail;
      if (d.id !== meeting.id) return;
      setAuto(autoAiState(meeting.id));
    };
    window.addEventListener(AI_AUTO_EVENT, on);
    return () => window.removeEventListener(AI_AUTO_EVENT, on);
  }, [meeting.id]);

  // Плашка ошибки — вверху вкладки, а кнопки отчётов и вопроса — внизу.
  const fail = (text: string) => {
    setError(text);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const aiCfg = () => {
    const s = getSettings();
    if (!isAiConfigured(s)) {
      fail("Подключите ИИ в «Настройки → ИИ»: адрес сервера и ключ.");
      return null;
    }
    if (!hasTranscript) {
      fail("Сначала расшифруйте встречу: ИИ работает с текстом разговора.");
      return null;
    }
    setError("");
    return s.ai;
  };

  const ctx = () => meetingContext(meeting, labels);

  const generate = async (what: ReportKind) => {
    const c = aiCfg();
    if (!c || busy) return;
    setBusy(what);
    try {
      onReport(what, await api.generateReport(meeting.id, what, c, ctx()));
      clearAutoAiError(meeting.id);
      if (!editRef.current) onKind(what);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy("");
    }
  };

  const doSuggest = async () => {
    const c = aiCfg();
    if (!c || busy) return;
    setBusy("suggest");
    try {
      const m = await api.suggestMeta(meeting.id, c, ctx());
      await api.updateMeetingMeta(
        meeting.id,
        m.title || meeting.title,
        m.participants || meeting.participants,
        m.topic || meeting.topic,
      );
      onMetaSaved();
      clearAutoAiError(meeting.id);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy("");
    }
  };

  const doAsk = async () => {
    const c = aiCfg();
    if (!c || busy || !question.trim()) return;
    setBusy("ask");
    try {
      setAnswer(await api.askNamed(meeting.id, c, question, ctx()));
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy("");
    }
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      await api.saveReportEdit(meeting.id, kind, editBase, draft);
      onReport(kind, draft);
      setEditKind(null);
    } catch (e) {
      fail(String(e));
    } finally {
      setSaving(false);
    }
  };

  const anyBusy = busy !== "" || !!auto;
  const content = reports[kind];
  const meta = REPORT_META[kind];
  const editing = editKind === kind;
  const model = getSettings().ai.model;
  const others = REPORT_ORDER.filter((k) => k !== kind && (reports[k] || PRESETS.includes(k)));

  const doc = (
    <section className="grp doc">
      <header className="doc-head">
        {kind !== "summary" && (
          <button type="button" className="back" onClick={() => onKind("summary")}>
            <ChevronLeft aria-hidden="true" />
            Итоги
          </button>
        )}
        <h2>{meta.title}</h2>
        {content && !editing && (
          <>
            {kind === "agent" && (
              // Инструкция для ИИ копируется как есть: агенты понимают Markdown.
              <CopyButton text={content} title="Скопировать с разметкой, чтобы вставить в ИИ-агента" />
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setError("");
                setEditKind(kind);
                setDraft(content);
                setEditBase(content);
              }}
              title="Исправить текст"
              aria-label="Исправить текст отчёта"
            >
              <PencilLine aria-hidden="true" />
            </button>
            {PRESETS.includes(kind) && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => void generate(kind)}
                disabled={anyBusy}
                title="Создать заново"
                aria-label="Создать отчёт заново"
              >
                <RefreshCw className={busy === kind ? "spinning" : undefined} aria-hidden="true" />
              </button>
            )}
          </>
        )}
        {editing && (
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => setEditKind(null)} disabled={saving}>
              Отмена
            </button>
            <button type="button" className="btn primary" onClick={() => void saveEdit()} disabled={saving}>
              {saving ? "Сохраняю…" : "Сохранить"}
            </button>
          </div>
        )}
      </header>
      {editing ? (
        <textarea
          className="doc-edit"
          value={draft}
          aria-label="Текст отчёта"
          onChange={(e) => setDraft(e.target.value)}
          rows={Math.min(24, Math.max(8, draft.split("\n").length + 1))}
        />
      ) : content ? (
        <div className="prose">
          <Markdown>{content}</Markdown>
        </div>
      ) : (
        <div className="doc-empty">
          <p>
            {configured
              ? meta.what
              : "Подключите свой сервер ИИ, и после каждой расшифровки Memiro сам даст встрече название и соберёт итоги."}
          </p>
          <div className="btn-row">
            {configured ? (
              <button type="button" className="btn primary" onClick={() => void generate(kind)} disabled={anyBusy}>
                {busy === kind ? meta.busy : `Создать «${meta.title}»`}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => openSettings("ai")}>
                Подключить ИИ
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div className="pane">
      <div className="scroll" ref={scrollRef}>
        <article className="page">
          {auto && (
            <div className="status-line" role="status">
              <span className="spinner" aria-hidden="true" />
              {auto.label ?? "ИИ работает…"}
            </div>
          )}
          {error && (
            <div className="banner" role="alert">
              <span>{error}</span>
              <button type="button" className="link-btn" onClick={() => openBugReport({ title: "Ошибка ИИ", what: error })}>
                Сообщить об ошибке
              </button>
            </div>
          )}

          {answer && (
            <section className="grp doc answer">
              <header className="doc-head">
                <h2>Ответ</h2>
                <CopyButton text={() => stripMarkdown(answer)} title="Скопировать ответ" />
                <button type="button" className="icon-btn" onClick={() => setAnswer("")} title="Закрыть ответ" aria-label="Закрыть ответ">
                  <X aria-hidden="true" />
                </button>
              </header>
              <div className="prose">
                <Markdown>{answer}</Markdown>
              </div>
            </section>
          )}

          {doc}
          {kind === "summary" && notes}

          <Group title="Другие отчёты" foot={configured && model ? `Отчёты делает ${model} на вашем сервере.` : undefined}>
            {others.map((k) => {
              const Icon = ICONS[k];
              const ready = !!reports[k];
              return (
                <button
                  key={k}
                  type="button"
                  className="cell link"
                  onClick={() => (ready ? onKind(k) : void generate(k))}
                  disabled={!ready && anyBusy}
                >
                  <Icon className="cell-icon" aria-hidden="true" />
                  <span className="cell-text">
                    <span className="cell-title">{REPORT_META[k].title}</span>
                    <span className="cell-sub">{busy === k ? REPORT_META[k].busy : REPORT_META[k].what}</span>
                  </span>
                  <span className="cell-value">{busy === k ? <span className="spinner" aria-hidden="true" /> : ready ? "Готово" : "Создать"}</span>
                  <ChevronRight className="cell-chev" aria-hidden="true" />
                </button>
              );
            })}
            <button type="button" className="cell link" onClick={() => void doSuggest()} disabled={anyBusy}>
              <Heading className="cell-icon" aria-hidden="true" />
              <span className="cell-text">
                <span className="cell-title">Заголовок по разговору</span>
                <span className="cell-sub">Название встречи, участники и тема.</span>
              </span>
              <span className="cell-value">
                {busy === "suggest" ? <span className="spinner" aria-hidden="true" /> : "Придумать"}
              </span>
              <ChevronRight className="cell-chev" aria-hidden="true" />
            </button>
          </Group>
        </article>
      </div>

      <div className="ask-wrap">
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            void doAsk();
          }}
        >
          <Sparkles aria-hidden="true" />
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Спросить о встрече: что решили по срокам?"
            aria-label="Вопрос о встрече"
          />
          <button type="submit" className="send" disabled={anyBusy || !question.trim()} aria-label="Спросить" title="Спросить">
            {busy === "ask" ? <span className="spinner" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
          </button>
        </form>
      </div>
    </div>
  );
}
