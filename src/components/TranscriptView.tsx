import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { Check, PencilLine, Plus, Trash2, UserRoundPen } from "lucide-react";
import type { Transcript } from "../types";
import type { SpeakerLabels } from "../labels";
import { nameForSpeaker } from "../labels";
import { clock } from "../export";
import { modEnter } from "../platform";
import { newSpeakerId, runLength, speakerTones } from "../speakers";
import type { Gap } from "../transcriptedit";

interface Props {
  transcript: Transcript | null;
  activeIndex: number;
  labels: SpeakerLabels;
  onSeek: (secs: number) => void;
  /// Режим правки: реплики становятся редактируемыми.
  editing?: boolean;
  /// Доступные id говорящих для переназначения (в режиме правки).
  speakerOptions?: string[];
  onEditText?: (index: number, text: string) => void;
  onEditSpeaker?: (index: number, speaker: string) => void;
  onDeleteSegment?: (index: number) => void;
  /// Быстрая смена говорящего у реплики (без режима правки): `speaker` —
  /// id голоса или `null` для нового голоса; `following` — и следующие подряд
  /// реплики того же голоса.
  onReassign?: (index: number, speaker: string | null, following: boolean) => void;
  /// Правка текста одной реплики прямо в ленте (пустой текст — удалить);
  /// `speaker` — выбранный говорящий для новой реплики.
  onSaveText?: (index: number, text: string, speaker?: string, base?: Transcript | null, source?: Transcript | null) => void | boolean | Promise<void | boolean>;
  getEditBase?: () => Transcript | null;
  getEditDraft?: () => Transcript | null;
  /// Исходный (не цензурированный) текст реплики для правки.
  rawText?: (index: number) => string;
  /// Пропуски — паузы в тексте, где речь могла потеряться.
  gaps?: Gap[];
  onPlayRange?: (start: number, end: number) => void;
  onRecognizeGap?: (gap: Gap) => Promise<void>;
  /// Вставляет пустую реплику в пропуск; возвращает её индекс (для правки).
  onAddManual?: (gap: Gap) => Promise<number>;
  /// Вставляет пустую реплику после реплики `index`; возвращает её индекс.
  onAddAfter?: (index: number) => number;
  /// Открыть правку реплики снаружи (кнопка «＋ Реплика» в плеере).
  openRequest?: { index: number; nonce: number } | null;
  /// Почему реплика не распозналась (для дописанных пользователем).
  whyMissed?: (index: number) => string | undefined;
}

export function TranscriptView({
  transcript,
  activeIndex,
  labels,
  onSeek,
  editing = false,
  speakerOptions = [],
  onEditText,
  onEditSpeaker,
  onDeleteSegment,
  onReassign,
  onSaveText,
  getEditBase,
  getEditDraft,
  rawText,
  gaps = [],
  onPlayRange,
  onRecognizeGap,
  onAddManual,
  onAddAfter,
  openRequest,
  whyMissed,
}: Props) {
  // Правка одной реплики на месте: индекс и черновик текста.
  const [inlineAt, setInlineAt] = useState<number | null>(null);
  const [inlineText, setInlineText] = useState("");
  const [savingInline, setSavingInline] = useState(false);
  const [inlineError, setInlineError] = useState("");
  const inlineSavePending = useRef(false);
  const inlineBase = useRef<Transcript | null>(null);
  const inlineSource = useRef<Transcript | null>(null);
  // Говорящий новой реплики (выбирается прямо в редакторе).
  const [inlineSpeaker, setInlineSpeaker] = useState<string | undefined>(undefined);
  const [busyGap, setBusyGap] = useState<number | null>(null);
  const openInline = (i: number, text: string) => {
    if (inlineSavePending.current) return;
    setInlineError("");
    inlineBase.current = getEditBase?.() ?? null;
    inlineSource.current = getEditDraft?.() ?? null;
    setInlineAt(i);
    setInlineText(text);
    setInlineSpeaker(undefined);
  };
  const commitInline = async () => {
    if (inlineAt === null || inlineSavePending.current) return;
    inlineSavePending.current = true;
    setSavingInline(true);
    setInlineError("");
    try {
      const saved = getEditBase
        ? await onSaveText?.(inlineAt, inlineText, inlineSpeaker, inlineBase.current, inlineSource.current)
        : await onSaveText?.(inlineAt, inlineText, inlineSpeaker);
      if (saved !== false) setInlineAt(null);
      else setInlineError("Не удалось сохранить. Черновик оставлен на экране.");
    } catch {
      setInlineError("Не удалось сохранить. Черновик оставлен на экране.");
    } finally { inlineSavePending.current = false; setSavingInline(false); }
  };
  // Запрос снаружи: открыть правку и показать реплику.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openRequest) return;
    openInline(openRequest.index, "");
    requestAnimationFrame(() => {
      try {
        listRef.current
          ?.querySelector(`[data-turn="${openRequest.index}"]`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch {
        // jsdom
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);
  const cancelInline = () => {
    if (inlineSavePending.current) return;
    // Новая (ещё пустая) реплика, которую передумали писать, — убрать.
    if (inlineAt !== null && !(rawText?.(inlineAt) ?? "").trim()) onSaveText?.(inlineAt, "");
    setInlineAt(null);
  };
  const gapRow = (g: Gap) => (
    <div key={`gap-${g.start}`} className="gap-row">
      <span>
        Пропуск {clock(g.start)}–{clock(g.end)}
      </span>
      {onPlayRange && (
        <button type="button" onClick={() => onPlayRange(g.start, g.end)} title="Послушать это место">
          Послушать
        </button>
      )}
      {onRecognizeGap && (
        <button
          type="button"
          disabled={busyGap !== null}
          onClick={() => {
            setBusyGap(g.start);
            void onRecognizeGap(g).finally(() => setBusyGap(null));
          }}
          title="Распознать это место заново"
        >
          {busyGap === g.start ? "Распознаю…" : "Распознать"}
        </button>
      )}
      {onAddManual && (
        <button
          type="button"
          onClick={() => void onAddManual(g).then((i) => i >= 0 && openInline(i, ""))}
          title="Дописать реплику вручную"
        >
          Дописать
        </button>
      )}
    </div>
  );
  const activeRef = useRef<HTMLDivElement>(null);
  // Открытое меню «Кто говорит» (индекс реплики) и галочка «и следующие».
  // Меню — порталом в body с fixed-позицией: лента прокручивается и
  // обрезала бы его.
  const [menuAt, setMenuAt] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [following, setFollowing] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (menuAt === null) return;
    const close = () => setMenuAt(null);
    // Инерционная прокрутка сразу после клика (трекпад Mac) не закрывает меню.
    const openedAt = Date.now();
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if (Date.now() - openedAt > 400) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [menuAt]);
  // Под именем, а если снизу не помещается — над ним; не за краем окна.
  useLayoutEffect(() => {
    if (menuAt === null || !anchor) {
      setPos(null);
      return;
    }
    const h = menuRef.current?.offsetHeight ?? 0;
    const w = menuRef.current?.offsetWidth ?? 0;
    const below = anchor.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, anchor.top - 6 - h) : below;
    const left = Math.max(8, Math.min(anchor.left - 6, window.innerWidth - w - 8));
    setPos({ top, left });
  }, [menuAt, anchor, following]);

  useEffect(() => {
    // Во время правки (всей ленты или одной реплики) лента не уезжает.
    if (editing || inlineAt !== null) return;
    const el = activeRef.current;
    if (!el) return;
    try {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch {
      // jsdom / unsupported — ignore
    }
  }, [activeIndex, editing, inlineAt]);

  // Цвет голоса — тот же, что в волне плеера и на вкладке «Голоса».
  const tones = useMemo(() => speakerTones(transcript), [transcript]);
  const toneStyle = (id: string) => ({ ["--c" as string]: `var(--spk-${tones[id] ?? 1})` }) as CSSProperties;
  // Id для «Новый голос» в новой реплике.
  const newVoiceId = useMemo(() => (transcript ? newSpeakerId(transcript) : null), [transcript]);

  const draftRecovery = inlineAt !== null && !transcript?.segments[inlineAt] ? (
    <div className="turn-inline recovery" role="alert">
      <p>Расшифровка обновилась. Эта реплика ещё не сохранена — скопируйте её и добавьте заново.</p>
      <textarea aria-label="Несохранённая реплика" value={inlineText} readOnly rows={3} />
      <button type="button" className="btn" onClick={() => setInlineAt(null)}>Закрыть черновик</button>
    </div>
  ) : null;

  if (!transcript || transcript.segments.length === 0) {
    return <>{draftRecovery}<p className="list-empty">Расшифровки пока нет.</p></>;
  }

  return (
    <div ref={listRef} className={editing ? "transcript editing" : "transcript"}>
      {draftRecovery}
      {!editing && gaps.filter((g) => g.after === -1).map(gapRow)}
      {transcript.segments.map((seg, i) => {
        const active = i === activeIndex;
        const name = nameForSpeaker(labels, seg.speaker);
        const inline = !editing && inlineAt === i;
        // Новая реплика пользователя (ещё без текста) — с выбором говорящего.
        const isNew = inline && seg.origin === "user" && !seg.text.trim();
        const why = !editing && seg.origin === "user" ? whyMissed?.(i) : undefined;
        const mine = seg.speaker === "me";
        // Имя — у первой реплики подряд; у своих его заменяет сторона ленты.
        const prev = transcript.segments[i - 1];
        const first = !prev || prev.speaker !== seg.speaker || gaps.some((g) => g.after === i - 1);
        const openMenu = (el: HTMLElement) => {
          setFollowing(false);
          setAnchor(el.getBoundingClientRect());
          setMenuAt(menuAt === i ? null : i);
        };
        const cls = ["turn", mine ? "mine" : "", first ? "first" : "", !editing && active ? "active" : "", inline ? "inline-editing" : "", menuAt === i ? "menu-open" : ""]
          .filter(Boolean)
          .join(" ");

        if (editing) {
          return (
            <div key={i} className="turn-row" data-turn={i} style={toneStyle(seg.speaker)}>
              <div className="turn-row-head">
                {speakerOptions.length > 1 ? (
                  <select
                    className="select turn-speaker-sel"
                    value={seg.speaker}
                    onChange={(e) => onEditSpeaker?.(i, e.target.value)}
                    aria-label="Кто говорит"
                  >
                    {speakerOptions.map((sp) => (
                      <option key={sp} value={sp}>
                        {nameForSpeaker(labels, sp)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="turn-name">{name}</span>
                )}
                <span className="turn-time">{clock(seg.start_secs)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onDeleteSegment?.(i)}
                  title="Удалить реплику"
                  aria-label="Удалить реплику"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
              <textarea
                className="turn-edit"
                value={seg.text}
                aria-label={`Реплика ${clock(seg.start_secs)}`}
                rows={Math.max(1, Math.ceil(seg.text.length / 70))}
                onChange={(e) => onEditText?.(i, e.target.value)}
              />
            </div>
          );
        }

        return (
          <Fragment key={i}>
            <div ref={active ? activeRef : undefined} data-turn={i} className={cls} style={toneStyle(seg.speaker)}>
              {first && !mine && !inline && (
                onReassign ? (
                  <button
                    type="button"
                    className="turn-name"
                    aria-haspopup="menu"
                    aria-expanded={menuAt === i}
                    title="Сменить говорящего"
                    onClick={(e) => {
                      e.stopPropagation();
                      openMenu(e.currentTarget);
                    }}
                  >
                    {name}
                  </button>
                ) : (
                  <span className="turn-name">{name}</span>
                )
              )}
              {inline ? (
                <div className="turn-inline">
                  {isNew && speakerOptions.length > 0 && (
                    <div className="turn-who-pick" role="radiogroup" aria-label="Кто говорит">
                      {speakerOptions.map((sp) => {
                        const on = (inlineSpeaker ?? seg.speaker) === sp;
                        return (
                          <button
                            key={sp}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            className={on ? "chip on" : "chip"}
                            style={toneStyle(sp)}
                            onClick={() => setInlineSpeaker(sp)}
                          >
                            <i className="voice-dot" aria-hidden="true" />
                            {nameForSpeaker(labels, sp)}
                          </button>
                        );
                      })}
                      {newVoiceId && (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={inlineSpeaker === newVoiceId}
                          className={inlineSpeaker === newVoiceId ? "chip on" : "chip"}
                          onClick={() => setInlineSpeaker(newVoiceId)}
                          title="Голоса этого человека ещё нет в списке"
                        >
                          <Plus aria-hidden="true" />
                          Новый голос
                        </button>
                      )}
                    </div>
                  )}
                  <textarea
                    className="turn-edit"
                    autoFocus
                    value={inlineText}
                    disabled={savingInline}
                    rows={Math.max(2, Math.ceil(inlineText.length / 60))}
                    placeholder={isNew ? "Впишите, что слышно в записи…" : "Что было сказано…"}
                    onChange={(e) => setInlineText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") cancelInline();
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) commitInline();
                    }}
                  />
                  <div className="turn-inline-actions">
                    <span className="hint">{modEnter()} — сохранить. Пустой текст удалит реплику.</span>
                    <button type="button" className="btn" onClick={cancelInline} disabled={savingInline}>
                      Отмена
                    </button>
                    <button type="button" className="btn primary" onClick={commitInline} disabled={savingInline}>
                      Сохранить
                    </button>
                  </div>
                  {inlineError && <p className="bad" role="alert">{inlineError}</p>}
                </div>
              ) : (
                <div className="bubble-line">
                  <div className="bubble" onClick={() => onSeek(seg.start_secs)} title="Перейти к этому моменту">
                    {seg.text}
                  </div>
                  <div className="turn-side">
                    <button type="button" className="turn-time" onClick={() => onSeek(seg.start_secs)} aria-label={`Перейти к ${clock(seg.start_secs)}`}>
                      {clock(seg.start_secs)}
                    </button>
                    {(onSaveText || onReassign) && (
                      <div className="turn-tools">
                        {onSaveText && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Исправить текст реплики"
                            aria-label="Исправить текст реплики"
                            onClick={() => openInline(i, rawText ? rawText(i) : seg.text)}
                          >
                            <PencilLine aria-hidden="true" />
                          </button>
                        )}
                        {onReassign && (mine || !first) && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Сменить говорящего"
                            aria-label="Сменить говорящего"
                            aria-haspopup="menu"
                            aria-expanded={menuAt === i}
                            onClick={(e) => {
                              e.stopPropagation();
                              openMenu(e.currentTarget);
                            }}
                          >
                            <UserRoundPen aria-hidden="true" />
                          </button>
                        )}
                        {onSaveText && onAddAfter && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Добавить пропущенную реплику после этой"
                            aria-label="Добавить реплику после этой"
                            onClick={() => {
                              const at = onAddAfter(i);
                              if (at >= 0) openInline(at, "");
                            }}
                          >
                            <Plus aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {!inline && (seg.origin || why) && (
                <p className="turn-note">
                  {seg.origin && (
                    <span title="Повторная расшифровка и уточнение эту реплику не трогают">
                      {seg.origin === "user" ? "добавлено вами" : "исправлено"}
                    </span>
                  )}
                  {why && <span>Почему не распозналось: {why}</span>}
                </p>
              )}
              {menuAt === i && onReassign && createPortal(
                <div
                  ref={menuRef}
                  className="menu speaker-menu"
                  role="menu"
                  aria-label="Кто говорит"
                  style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <p className="menu-title">Кто говорит</p>
                  {speakerOptions.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      role="menuitemradio"
                      aria-checked={sp === seg.speaker}
                      className="menu-item"
                      style={toneStyle(sp)}
                      onClick={() => {
                        setMenuAt(null);
                        if (sp !== seg.speaker) onReassign(i, sp, following);
                      }}
                    >
                      <i className="voice-dot" aria-hidden="true" />
                      <span className="menu-label">{nameForSpeaker(labels, sp)}</span>
                      {sp === seg.speaker && <Check className="menu-chev" aria-hidden="true" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setMenuAt(null);
                      onReassign(i, null, following);
                    }}
                  >
                    <Plus aria-hidden="true" />
                    <span className="menu-label">Новый голос</span>
                  </button>
                  {runLength(transcript, i) > 1 && (
                    <label className="menu-check">
                      <input type="checkbox" checked={following} onChange={(e) => setFollowing(e.target.checked)} />
                      и следующие подряд ({runLength(transcript, i) - 1})
                    </label>
                  )}
                </div>,
                document.body,
              )}
            </div>
            {gaps.filter((g) => g.after === i).map(gapRow)}
          </Fragment>
        );
      })}
    </div>
  );
}
