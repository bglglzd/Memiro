import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  AudioLines,
  Download,
  Ellipsis,
  Folder,
  FolderOpen,
  Languages,
  PencilLine,
  RefreshCw,
  Replace,
  Scissors,
  Share,
  Trash2,
  WandSparkles,
} from "lucide-react";
import type { Collection, ExportTrack, Meeting, ReportKind, TrackFile, Transcript, TranscribeState } from "../types";
import { api, releaseUrl } from "../api";
import { logError } from "../log";

/// Состояние <audio> для лога: схема ссылки, готовность, код ошибки медиа.
function mediaState(a: HTMLMediaElement): string {
  const scheme = (a.currentSrc || a.src || "none").split(":")[0];
  const err = a.error ? `err=${a.error.code} ${a.error.message}` : "err=-";
  return `src=${scheme} ready=${a.readyState} net=${a.networkState} ${err}`.trim();
}
import { getMeetingLanguage, setMeetingLanguage } from "../language";
import { getLabels, setLabels as saveLabels, nameForSpeaker } from "../labels";
import type { SpeakerLabels } from "../labels";
import { activeSegmentIndex } from "../playback";
import { clock, stripMarkdown, transcriptToPlain } from "../export";
import { longDate } from "../library";
import { humanDuration } from "../util";
import { WAVE_BUCKETS } from "../waveform";
import type { WaveSource, WaveTrack } from "../waveform";
import { mergeSpeakers, newSpeakerId, reassignSegment, renumberSpeakers } from "../speakers";
import { AI_AUTO_EVENT, REPORT_META, REPORTS_EVENT, autoAiError } from "../reports";
import type { AiAutoDetail } from "../reports";
import { applyPolicy } from "../profanity";
import { findGaps, insertSegments, newSegmentAfter, newSegmentAt, setSegmentText, speakerNear } from "../transcriptedit";
import { learnedLabel, learnFromEdit, mergeLearned } from "../learn";
import type { Gap } from "../transcriptedit";
import { getSettings, isAiConfigured, profanityPolicy, saveSettings, SETTINGS_EVENT } from "../settings";
import { runAutoCorrect, TRANSCRIPT_EVENT } from "../aiauto";
import { TranscriptView } from "./TranscriptView";
import { SpeakersPanel } from "./SpeakersPanel";
import { ExportModal } from "./ExportModal";
import { AudioEditor } from "./AudioEditor";
import { AiPanel } from "./AiPanel";
import { CopyLogButton } from "./CopyLogButton";
import { openBugReport } from "../bugreport";
import { CopyButton } from "./CopyButton";
import { MeetingCorrections } from "./MeetingCorrections";
import { MEETING_TEXT_EVENT } from "../fixes";
import { ConfirmDialog } from "./ConfirmDialog";
import { FolderItems } from "./FolderItems";
import { MeetingEditDialog } from "./MeetingEditDialog";
import type { MeetingPatch } from "./MeetingEditDialog";
import { Menu, MenuBack, MenuItem, MenuSeparator } from "./Menu";
import { isRate, PlayerBar } from "./PlayerBar";
import { Cell, Group, Segmented, Sheet } from "./ui";

type Tab = "summary" | "transcript" | "voices";
type MenuPage = "main" | "folder" | "tracks" | "lang";

interface Props {
  meeting: Meeting;
  transState?: TranscribeState;
  /// `totalVoices` — число означает всех голосов (живая встреча), а не собеседников.
  onTranscribe: (speakerCount: number | null, solo: boolean, totalVoices?: boolean) => void;
  onMetaSaved: () => void;
  /// Папки списка — для «В папку» в меню встречи.
  collections?: Collection[];
  onMove?: (collection: string) => void | Promise<void>;
  onDelete?: () => void;
}

/// Русское склонение слова по числу: 1 голос, 2 голоса, 5 голосов.
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

const RATE_KEY = "3uxo.playbackRate";
function loadRate(): number {
  try {
    const v = Number(localStorage.getItem(RATE_KEY));
    return isRate(v) ? v : 1;
  } catch {
    return 1;
  }
}

export function MeetingView({ meeting, transState, onTranscribe, onMetaSaved, collections = [], onMove, onDelete }: Props) {
  // С подключённым ИИ встреча открывается на сути, без него — на тексте.
  const [tab, setTab] = useState<Tab>(() => (isAiConfigured(getSettings()) ? "summary" : "transcript"));
  const [reportKind, setReportKind] = useState<ReportKind>("summary");
  const [menuPage, setMenuPage] = useState<MenuPage | null>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const [details, setDetails] = useState(false);
  const [fixesOpen, setFixesOpen] = useState(false);
  const [fixesBusy, setFixesBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Расшифровка прочитана с диска (есть она или нет).
  const [loaded, setLoaded] = useState(false);
  const [wave, setWave] = useState<WaveSource | null>(null);
  // Импортированная запись — одна дорожка audio.wav (без разделения «Я/Собеседник»).
  const isImported = meeting.source === "imported";
  // Живая встреча, записанная микрофоном: голоса разделены в дорожке
  // микрофона — число в интерфейсе означает всех голосов, как у импорта.
  const [voiceTrack, setVoiceTrack] = useState<string | null>(null);
  const isRoom = !isImported && voiceTrack === "mic.wav";
  const allVoices = isImported || isRoom;
  // Соло-режим «я один»: помечается при старте записи (см. App.handleStart).
  // Расшифровываем только микрофон, один голос «Я», без диаризации.
  const isSolo =
    !isImported && localStorage.getItem(`3uxo.solo.${meeting.id}`) === "1";

  const [lang, setLang] = useState(() => getMeetingLanguage(meeting.id));
  useEffect(() => setLang(getMeetingLanguage(meeting.id)), [meeting.id]);

  const micRef = useRef<HTMLAudioElement>(null);
  const sysRef = useRef<HTMLAudioElement>(null);

  const [micUrl, setMicUrl] = useState("");
  const [sysUrl, setSysUrl] = useState("");
  const [transcript, setTranscriptState] = useState<Transcript | null>(null);
  const uiTranscript = useRef<Transcript | null>(null);
  const setTranscript = useCallback((value: Transcript | null) => {
    uiTranscript.current = value;
    setTranscriptState(value);
  }, []);
  const savedTranscript = useRef<Transcript | null>(null);
  const setSavedTranscript = useCallback((value: Transcript | null) => {
    savedTranscript.current = value;
    setTranscript(value);
  }, [setTranscript]);
  // UI-only placeholders are not part of the file snapshot used for merging.
  const savedAtRender = savedTranscript.current;
  const [error, setError] = useState("");
  // Ошибка фонового ИИ (название, итоги, исправление текста) — видна на любой вкладке.
  const [aiError, setAiError] = useState("");
  // Правка расшифровки: черновик живёт отдельно, пишется в файл по «Сохранить».
  const [editing, setEditing] = useState(false);
  // Политика нецензурной лексики: расшифровка хранится дословно, показ,
  // копия и экспорт — по политике (меняется в настройках на лету).
  const [policy, setPolicy] = useState(() => profanityPolicy());
  useEffect(() => {
    const on = () => setPolicy(profanityPolicy());
    window.addEventListener(SETTINGS_EVENT, on);
    return () => window.removeEventListener(SETTINGS_EVENT, on);
  }, []);
  const [draft, setDraft] = useState<Transcript | null>(null);
  const draftBase = useRef<Transcript | null>(null);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // Скорость воспроизведения (1× / 1.5× / 2×) — общая для всех встреч.
  const [rate, setRate] = useState(() => loadRate());
  useEffect(() => {
    for (const a of [micRef.current, sysRef.current]) {
      if (!a) continue;
      a.defaultPlaybackRate = rate;
      a.playbackRate = rate;
    }
  }, [rate, micUrl, sysUrl]);
  const changeRate = (r: number) => {
    setRate(r);
    try {
      localStorage.setItem(RATE_KEY, String(r));
    } catch {
      /* без хранилища — только на сеанс */
    }
  };
  // Отдельный режим — правка аудио (вырезание фрагментов) на таймлайне.
  const [editorOpen, setEditorOpen] = useState(false);
  // Версия файлов дорожек: меняется после правки аудио, чтобы <audio> и
  // длительность перечитались, а не остались в кеше webview.
  const [audioVersion, setAudioVersion] = useState(0);

  const [title, setTitle] = useState(meeting.title);
  const [participants, setParticipants] = useState(meeting.participants);
  const [topic, setTopic] = useState(meeting.topic);
  const [notes, setNotes] = useState(meeting.notes ?? "");
  const [labels, setLbls] = useState<SpeakerLabels>(() => getLabels(meeting.id));

  // Сколько голосов (для разделения): "auto" (по умолчанию) | "1".."8".
  // Импорт — всего говорящих, запись — собеседников (кроме «Я»).
  const [speakerSel, setSpeakerSel] = useState<string>(
    () => localStorage.getItem(`3uxo.speakers.${meeting.id}`) ?? "auto",
  );
  // ИИ-отчёты встречи (общие для ИИ-панели и экспорта).
  const [reports, setReports] = useState<Partial<Record<ReportKind, string>>>({});
  const [showExport, setShowExport] = useState(false);
  // Есть сохранённый анализ голосов → число голосов меняется мгновенно.
  const [hasVoices, setHasVoices] = useState(false);
  const [reclustering, setReclustering] = useState(false);
  const [notice, setNotice] = useState("");
  // Прослушивание образца голоса: где остановиться.
  const stopAtRef = useRef<number | null>(null);
  // ▶ нажали, пока запись ещё грузится (длинная встреча — сотни МБ): играть,
  // как только она будет готова, а не падать с AbortError.
  const wantPlayRef = useRef(false);
  const [mediaReady, setMediaReady] = useState(false);
  // Дорожки ещё грузятся (false — загружены или не загрузились).
  const [audioLoading, setAudioLoading] = useState(true);
  // Готовность элементов: при двух дорожках играть, только когда готовы обе.
  const micReadyRef = useRef(false);
  const sysReadyRef = useRef(false);
  // Номер запроса play(): пауза/смена записи делают прежний запрос устаревшим,
  // его AbortError уже ничего не значит.
  const playReqRef = useRef(0);
  const updateSpeakerSel = (v: string) => {
    setSpeakerSel(v);
    localStorage.setItem(`3uxo.speakers.${meeting.id}`, v);
  };
  const speakerCountValue = (): number | null =>
    speakerSel === "auto" ? null : Number(speakerSel);

  const updateLabel = (key: string, value: string) => {
    const next = { ...labels, [key]: value };
    setLbls(next);
    saveLabels(meeting.id, next);
  };

  useEffect(() => {
    let alive = true;
    setSavedTranscript(null);
    setTitle(meeting.title);
    setParticipants(meeting.participants);
    setTopic(meeting.topic);
    setNotes(meeting.notes ?? "");
    setTime(0);
    setPlaying(false);
    setError("");
    setAiError(autoAiError(meeting.id));
    setEditing(false);
    setDraft(null);
    setLbls(getLabels(meeting.id));
    setEditorOpen(false);
    setNotice("");
    setReports({});
    setLoaded(false);
    api.getTranscript(meeting.id).then((value) => { if (alive) setSavedTranscript(value); }).catch(() => {}).finally(() => { if (alive) setLoaded(true); });
    api.getReports(meeting.id).then((value) => { if (alive) setReports(value); }).catch(() => {});
    api.hasVoiceAnalysis(meeting.id).then((value) => { if (alive) setHasVoices(value); }).catch(() => { if (alive) setHasVoices(false); });
    api.voiceAnalysisTrack(meeting.id).then((value) => { if (alive) setVoiceTrack(value); }).catch(() => { if (alive) setVoiceTrack(null); });
    return () => { alive = false; };
  }, [meeting.id, isImported]);

  // Фоновое уточнение трудных мест: прогресс и перезагрузка улучшенной
  // расшифровки по ходу.
  const [refine, setRefine] = useState<{ running: boolean; done: number; total: number; improved: number; pending: number }>(
    { running: false, done: 0, total: 0, improved: 0, pending: 0 },
  );
  // ИИ-корректура расшифровки: идёт (сколько пачек готово), итог, можно ли откатить.
  const [aiFix, setAiFix] = useState<{ running: boolean; done: number; total: number; changed: number | null; undo: boolean }>(
    { running: false, done: 0, total: 0, changed: null, undo: false },
  );
  useEffect(() => {
    let alive = true;
    setAiFix({ running: false, done: 0, total: 0, changed: null, undo: false });
    const check = () =>
      api
        .aiCorrectionAvailable(meeting.id)
        .then((undo) => alive && setAiFix((a) => ({ ...a, undo })))
        .catch(() => {});
    void check();
    const un = listen<{ id: string; done: number; total: number }>("ai-fix-progress", (e) => {
      if (e.payload.id !== meeting.id || !alive) return;
      setAiFix((a) => ({ ...a, running: e.payload.done < e.payload.total, done: e.payload.done, total: e.payload.total }));
    }).catch(() => () => {});
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; changed: number }>).detail;
      if (d.id !== meeting.id || !alive) return;
      setAiFix((a) => ({ ...a, running: false, changed: d.changed }));
      api.getTranscript(meeting.id).then((t) => alive && setSavedTranscript(t)).catch(() => {});
      void check();
    };
    window.addEventListener(TRANSCRIPT_EVENT, onChanged);
    return () => {
      alive = false;
      un.then((f) => f()).catch(() => {});
      window.removeEventListener(TRANSCRIPT_EVENT, onChanged);
    };
  }, [meeting.id]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<AiAutoDetail>).detail;
      if (d.id !== meeting.id) return;
      setAiError(autoAiError(d.id) || (d.error ?? ""));
      // Автоправка упала посреди пачек (таймаут): прогресс больше не придёт.
      if (d.op === "correct" && !d.busy && d.error) setAiFix((a) => ({ ...a, running: false }));
    };
    window.addEventListener(AI_AUTO_EVENT, on);
    return () => window.removeEventListener(AI_AUTO_EVENT, on);
  }, [meeting.id]);
  const startAiFix = () => {
    setAiFix((a) => ({ ...a, running: true, done: 0, total: 0, changed: null }));
    void runAutoCorrect(meeting.id, true).then((n) => {
      if (n === null) setAiFix((a) => ({ ...a, running: false }));
    });
  };
  const undoAiFix = async () => {
    try {
      const t = await api.revertAiCorrection(meeting.id);
      setSavedTranscript(t);
      setAiFix({ running: false, done: 0, total: 0, changed: null, undo: false });
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => {
    let alive = true;
    const status = () =>
      api
        .refineStatus(meeting.id)
        .then((s) => {
          if (!alive || !s) return;
          setRefine((r) => ({ ...r, running: !!s.running, pending: s.pending ?? 0, total: r.total || (s.pending ?? 0) }));
        })
        .catch(() => {});
    void status();
    const un = listen<{ id: string; done: number; total: number; improved: number; finished: boolean }>(
      "refine-progress",
      (e) => {
        const p = e.payload;
        if (p.id !== meeting.id || !alive) return;
        setRefine((r) => {
          if (p.improved > r.improved || p.finished) {
            api.getTranscript(meeting.id).then((t) => alive && setSavedTranscript(t)).catch(() => {});
          }
          return { running: !p.finished, done: p.done, total: p.total, improved: p.improved, pending: p.finished ? 0 : r.pending };
        });
        if (p.finished) void status();
      },
    ).catch(() => () => {});
    return () => {
      alive = false;
      un.then((f) => f()).catch(() => {});
    };
  }, [meeting.id]);
  const startRefine = () => {
    setRefine((r) => ({ ...r, running: true, done: 0, improved: 0 }));
    void api.refineTranscript(meeting.id).catch(() => setRefine((r) => ({ ...r, running: false })));
  };
  const stopRefine = () => void api.cancelRefine(meeting.id).catch(() => {});

  // Встречу поправили извне (меню «⋯» в списке, авто-заголовок) — подтягиваем.
  useEffect(() => setTitle(meeting.title), [meeting.title]);
  useEffect(() => setParticipants(meeting.participants), [meeting.participants]);
  useEffect(() => setTopic(meeting.topic), [meeting.topic]);
  useEffect(() => setNotes(meeting.notes ?? ""), [meeting.notes]);

  // Отчёты обновились в фоне (авто-итоги после расшифровки).
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<{ id: string }>).detail?.id !== meeting.id) return;
      api.getReports(meeting.id).then(setReports).catch(() => {});
    };
    window.addEventListener(REPORTS_EVENT, on);
    return () => window.removeEventListener(REPORTS_EVENT, on);
  }, [meeting.id]);

  useEffect(() => {
    let alive = true;
    const on = (event: Event) => {
      if ((event as CustomEvent<{ id: string }>).detail?.id !== meeting.id) return;
      api.getTranscript(meeting.id).then((value) => { if (alive) setSavedTranscript(value); }).catch(() => {});
      api.getReports(meeting.id).then((value) => { if (alive) setReports(value); }).catch(() => {});
    };
    window.addEventListener(MEETING_TEXT_EVENT, on);
    return () => { alive = false; window.removeEventListener(MEETING_TEXT_EVENT, on); };
  }, [meeting.id]);

  // Ссылки на дорожки. `audioVersion` подмешивает метку версии в asset-URL:
  // после правки аудио путь тот же, и без неё webview отдаёт старый файл.
  // Плеер играет сводную запись (вы и собеседник на одной дорожке) — без
  // рассинхрона двух <audio>. Не вышло её собрать — прежние две дорожки.
  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    const bust = audioVersion || undefined;
    setMicUrl("");
    setSysUrl("");
    setPlaying(false);
    setMediaReady(false);
    setAudioLoading(true);
    wantPlayRef.current = false;
    micReadyRef.current = false;
    sysReadyRef.current = false;
    playReqRef.current++;
    const keep = (url: string) => {
      if (alive) urls.push(url);
      else releaseUrl(url);
      return alive;
    };
    (async () => {
      try {
        const url = await api.mergedUrl(meeting.id, bust);
        if (keep(url)) setMicUrl(url);
        return;
      } catch (e) {
        logError(`merged audio ${meeting.id}`, e);
      }
      try {
        if (isImported) {
          const url = await api.trackUrl(meeting.id, "audio.wav", bust);
          if (keep(url)) setMicUrl(url);
        } else {
          // Обе дорожки — разом: иначе ▶ заиграет «Я» без собеседника.
          const mic = await api.trackUrl(meeting.id, "mic.wav", bust);
          if (!keep(mic)) return;
          const sys = await api.trackUrl(meeting.id, "system.wav", bust);
          if (!keep(sys)) return;
          setMicUrl(mic);
          setSysUrl(sys);
        }
      } catch (e) {
        logError(`tracks ${meeting.id}`, e);
        if (alive) {
          wantPlayRef.current = false;
          setPlaying(false);
          setError(`Не удалось загрузить запись: ${String(e)}`);
        }
      } finally {
        if (alive) setAudioLoading(false);
      }
    })();
    return () => {
      alive = false;
      urls.forEach(releaseUrl);
    };
  }, [meeting.id, isImported, audioVersion]);

  // Волна плеера: ваша дорожка и дорожка собеседника, у импорта, заметки и
  // живой встречи — одна. Не прочиталась — плеер работает с ровной линией.
  useEffect(() => {
    let alive = true;
    setWave(null);
    const peaks = async (track: TrackFile): Promise<WaveTrack> => {
      const w = await api.waveform(meeting.id, track, WAVE_BUCKETS);
      return { peaks: w.peaks, secs: w.duration_secs };
    };
    (async () => {
      try {
        if (isImported) {
          const top = await peaks("audio.wav");
          if (alive) setWave({ top });
        } else if (isSolo || isRoom) {
          const top = await peaks("mic.wav");
          if (alive) setWave({ top });
        } else {
          const [top, bottom] = await Promise.all([peaks("mic.wav"), peaks("system.wav")]);
          if (alive) setWave({ top, bottom });
        }
      } catch (e) {
        logError(`waveform ${meeting.id}`, e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [meeting.id, isImported, isSolo, isRoom, audioVersion]);

  // Перезагрузка расшифровки, когда фоновая задача завершилась.
  useEffect(() => {
    if (transState?.doneToken) {
      // Новая расшифровка перетирает черновик правок — выходим из режима правки.
      setEditing(false);
      setDraft(null);
      setNotice("");
      api.getTranscript(meeting.id).then(setSavedTranscript).catch(() => {});
      // Отчёты по прежнему тексту убраны вместе с ним.
      api.getReports(meeting.id).then(setReports).catch(() => {});
      api.hasVoiceAnalysis(meeting.id).then(setHasVoices).catch(() => {});
      api.voiceAnalysisTrack(meeting.id).then(setVoiceTrack).catch(() => {});
    }
  }, [transState?.doneToken, meeting.id]);

  const transcribing = transState?.running ?? false;
  const percent = transState?.percent ?? 0;
  const stage = transState?.stage;
  const done = transState?.done ?? 0;
  const total = transState?.total ?? 0;
  const stageLabel =
    stage === "download"
      ? "Скачивание модели распознавания (один раз)"
      : stage === "download-voices"
        ? "Скачивание модели голосов (один раз)"
        : stage === "loading"
          ? "Подготовка модели"
          : stage === "diarize"
            ? "Разделение голосов"
            : stage === "refine"
              ? "Уточнение трудных мест"
            : stage === "system"
              ? "Расшифровка собеседника"
              : isImported
                ? "Расшифровка"
                : isSolo
                  ? "Расшифровка"
                  : "Расшифровка «Я»";
  const downloading = stage === "download" || stage === "download-voices";
  // Ошибка ИИ не прячется за ошибкой записи: у них разные причины.
  const shownErrors = [error || transState?.error || "", aiError].filter(Boolean);

  const activeIndex = useMemo(
    () => (transcript ? activeSegmentIndex(transcript.segments, time) : -1),
    [transcript, time],
  );

  // Уникальные говорящие в расшифровке (для переименования импортированных).
  const speakers = useMemo(
    () =>
      transcript
        ? Array.from(new Set(transcript.segments.map((s) => s.speaker)))
        : [],
    [transcript],
  );

  const startPlayback = () => {
    const mic = micRef.current;
    if (!mic) return;
    // Своего регулятора громкости у плеера нет — элемент всегда на 100 %
    // (если кто-то его приглушил, это видно в логе). Громкость потока в
    // системном микшере — отдельно, её приложение не трогает.
    for (const el of [mic, sysRef.current]) {
      if (!el) continue;
      if (el.volume !== 1 || el.muted) logError(`audio ${meeting.id}`, `volume ${el.volume}${el.muted ? " muted" : ""} → 1`);
      el.volume = 1;
      el.muted = false;
    }
    const req = ++playReqRef.current;
    const sys = sysUrl && sysRef.current && !sysRef.current.error ? sysRef.current : null;
    void Promise.all([mic.play(), ...(sys ? [sys.play()] : [])])
      .then(() => {
        if (req === playReqRef.current) setPlaying(true);
      })
      .catch((e) => {
        // Пауза или смена записи, пока play() ждал, — запрос уже отменён.
        if (req !== playReqRef.current) return;
        mic.pause();
        sysRef.current?.pause();
        setPlaying(false);
        logError(`play ${meeting.id} (${mediaState(mic)})`, e);
        setError(`Не удалось воспроизвести запись: ${String(e)}`);
      });
    setPlaying(true);
  };

  // Плеер готов, когда загрузилась запись (при двух дорожках — обе); ▶,
  // нажатый раньше, срабатывает здесь.
  const tracksReady = () => {
    if (!micReadyRef.current || (sysUrl && !sysReadyRef.current)) return;
    setMediaReady(true);
    if (wantPlayRef.current) {
      wantPlayRef.current = false;
      startPlayback();
    }
  };

  const togglePlay = () => {
    stopAtRef.current = null;
    const mic = micRef.current;
    if (!mic) return;
    if (playing) {
      wantPlayRef.current = false;
      playReqRef.current++;
      mic.pause();
      sysRef.current?.pause();
      setPlaying(false);
    } else if (!mediaReady) {
      // Запись не загрузилась — ждать нечего (ошибка уже показана).
      if (!audioLoading && !micUrl) return;
      wantPlayRef.current = true;
      setPlaying(true);
    } else {
      startPlayback();
    }
  };

  // Образец голоса: перемотать к реплике и проиграть только её.
  const playSample = (start: number, end: number) => {
    stopAtRef.current = end;
    seek(start);
    if (!micRef.current) return;
    startPlayback();
  };

  const seek = (t: number) => {
    if (micRef.current) micRef.current.currentTime = t;
    if (sysRef.current) sysRef.current.currentTime = t;
    setTime(t);
  };

  const saveMeta = async () => {
    // Пользователь поменял заголовок сам — авто-заголовок его больше не трогает.
    if (title !== meeting.title) localStorage.setItem(`3uxo.titleEdited.${meeting.id}`, "1");
    try {
      await api.updateMeetingMeta(meeting.id, title, participants, topic);
      onMetaSaved();
    } catch (e) {
      setError(String(e));
    }
  };

  // «Название и участники…» — всё о встрече в одном листе.
  const saveDetails = async (patch: MeetingPatch) => {
    if (patch.title !== meeting.title) localStorage.setItem(`3uxo.titleEdited.${meeting.id}`, "1");
    await api.updateMeetingMeta(meeting.id, patch.title, patch.participants, patch.topic);
    await api.updateMeetingNotes(meeting.id, patch.notes);
    setTitle(patch.title);
    setParticipants(patch.participants);
    setTopic(patch.topic);
    setNotes(patch.notes);
    setDetails(false);
    onMetaSaved();
  };

  const saveNotes = async () => {
    if (notes === (meeting.notes ?? "")) return;
    try {
      await api.updateMeetingNotes(meeting.id, notes);
      onMetaSaved();
    } catch (e) {
      setError(String(e));
    }
  };

  // Аудио изменилось в редакторе (вырезали фрагменты или вернули оригинал):
  // перечитываем дорожки, длительность и расшифровку — её времена сдвинулись
  // вместе со звуком; список встреч обновляем ради новой длительности.
  const handleAudioApplied = () => {
    setAudioVersion(Date.now());
    setDuration(0);
    setTime(0);
    setPlaying(false);
    setEditing(false);
    setDraft(null);
    api.getTranscript(meeting.id).then(setSavedTranscript).catch(() => {});
    onMetaSaved();
  };

  const openFolder = async () => {
    try {
      // В папке сразу лежит и сводная запись разговора.
      await api.mergedAudio(meeting.id).catch(() => {});
      await api.openMeetingFolder(meeting.id);
    } catch (e) {
      setError(`Не удалось открыть папку встречи: ${String(e)}`);
    }
  };

  const downloadAudio = async (track: ExportTrack, label: string) => {
    try {
      const path = await save({
        defaultPath: `${meeting.title || "meeting"} — ${label}.wav`,
        filters: [{ name: "WAV", extensions: ["wav"] }],
      });
      if (path) await api.exportAudio(meeting.id, track, path);
    } catch (e) {
      setError(String(e));
    }
  };

  const nameOf = (id: string) => nameForSpeaker(labels, id);

  // ---- Правка расшифровки ----
  const startEdit = () => {
    if (!transcript || !savedAtRender) return;
    draftBase.current = savedAtRender;
    setDraft({ segments: transcript.segments.map((s) => ({ ...s })) });
    setEditing(true);
  };
  const cancelEdit = () => {
    setEditing(false);
    setDraft(null);
  };
  const editText = (i: number, text: string) =>
    setDraft((d) =>
      d
        ? { segments: d.segments.map((s, j) => (j === i ? { ...s, text, origin: s.origin ?? "edited" } : s)) }
        : d,
    );
  const editSpeaker = (i: number, speaker: string) =>
    setDraft((d) =>
      d
        ? { segments: d.segments.map((s, j) => (j === i ? { ...s, speaker } : s)) }
        : d,
    );
  // ---- Правка прямо в ленте: текст реплики, пропуски ----
  const gaps = useMemo(() => (transcript ? findGaps(transcript, 3, duration) : []), [transcript, duration]);
  const persist = async (t: Transcript, base = savedAtRender) => {
    if (!base) return false;
    try {
      const stored = await api.saveTranscriptEdits(meeting.id, base, t);
      setSavedTranscript(stored);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  };
  // Почему не распозналась дописанная реплика: начало реплики → причина.
  const [why, setWhy] = useState<Record<string, string>>({});
  // Открыть правку новой реплики (кнопка в плеере).
  const [openRequest, setOpenRequest] = useState<{ index: number; nonce: number } | null>(null);
  const saveText = async (i: number, text: string, speaker?: string, base?: Transcript | null, editSource?: Transcript | null) => {
    const source = editSource ?? transcript;
    if (!source || !source.segments[i]) return false;
    const before = source.segments[i];
    const t = setSegmentText(source, i, text, speaker);
    if (!await persist(t, base ?? savedAtRender)) return false;
    if (!before || !text.trim() || before.text.trim() === text.trim()) return true;
    const added = before.origin === "user" && !before.text.trim();
    // Учимся на правке: термины и замены «как распознано → как правильно»
    // идут в словарь следующих расшифровок.
    const learned = learnFromEdit(added ? "" : before.text, text);
    if (learned.length) {
      const s = getSettings();
      saveSettings({ ...s, whisper: { ...s.whisper, learned: mergeLearned(s.whisper.learned ?? "", learned) } });
    }
    const learnedNote = learned.length ? `Запомнил для следующих расшифровок: ${learnedLabel(learned)}.` : "";
    setNotice(learnedNote);
    void api
      .recordCorrection(meeting.id, {
        kind: added ? "added" : "edited",
        start: before.start_secs,
        end: before.end_secs,
        before: added ? "" : before.text,
        after: text.trim(),
        speaker: speaker ?? before.speaker,
      })
      .then((d) => {
        if (d) setWhy((w) => ({ ...w, [before.start_secs.toFixed(2)]: d.text }));
      })
      .catch(() => {});
    return true;
  };
  const whyMissed = (i: number) => {
    const s = transcript?.segments[i];
    return s ? why[s.start_secs.toFixed(2)] : undefined;
  };
  // Пустая реплика после реплики `i` — пользователь впишет пропущенное.
  const addAfter = (i: number): number => {
    if (!transcript || !transcript.segments[i]) return -1;
    const { transcript: t, index } = insertSegments(transcript, [newSegmentAfter(transcript, i, duration)]);
    setTranscript(t);
    return index;
  };
  // «＋ Реплика» в плеере: пауза и новая реплика с текущего момента.
  const addAtPlayhead = () => {
    if (!transcript) return;
    if (playing) togglePlay();
    const at = micRef.current?.currentTime ?? time;
    const { transcript: t, index } = insertSegments(transcript, [newSegmentAt(transcript, at, duration)]);
    setTranscript(t);
    setTab("transcript");
    setOpenRequest({ index, nonce: Date.now() });
  };
  const recognizeGap = async (g: Gap) => {
    if (!transcript) return;
    try {
      const lang = getMeetingLanguage(meeting.id);
      const segs = await api.recognizeRange(meeting.id, g.start, g.end, lang, [lang], getSettings().whisper.model);
      if (segs.length === 0) {
        setNotice(`В промежутке ${clock(g.start)}–${clock(g.end)} речь не распознана — можно дописать вручную.`);
        return;
      }
      const speaker = speakerNear(transcript, g);
      const { transcript: t } = insertSegments(
        transcript,
        segs.map((s) => ({ ...s, speaker })),
      );
      setNotice("");
      await persist(t);
    } catch (e) {
      setError(String(e));
    }
  };
  const addManual = async (g: Gap): Promise<number> => {
    if (!transcript) return -1;
    const start = g.start + 0.01;
    const { transcript: t, index } = insertSegments(transcript, [
      { speaker: speakerNear(transcript, g), start_secs: start, end_secs: Math.min(g.end, start + 4), text: "", origin: "user" },
    ]);
    setTranscript(t);
    return index;
  };

  // Быстрая смена говорящего в ленте (без режима правки) — сразу в файл.
  const reassign = async (i: number, speaker: string | null, following: boolean) => {
    if (!transcript) return;
    const t = reassignSegment(transcript, i, speaker ?? newSpeakerId(transcript), following);
    await persist(t);
  };
  const deleteSegment = (i: number) =>
    setDraft((d) => (d ? { segments: d.segments.filter((_, j) => j !== i) } : d));
  const saveEdit = async () => {
    if (!draft || !draftBase.current) return;
    // Пустые после правки реплики убираем (очистка текста = удалить строку).
    const cleaned: Transcript = {
      segments: draft.segments.filter((s) => s.text.trim().length > 0),
    };
    try {
      const stored = await api.saveTranscriptEdits(meeting.id, draftBase.current, cleaned);
      setSavedTranscript(stored);
      setEditing(false);
      setDraft(null);
    } catch (e) {
      setError(String(e));
    }
  };

  // ---- Голоса ----
  const changeCount = async (v: string) => {
    updateSpeakerSel(v);
    if (!hasVoices || !transcript) {
      setNotice(
        transcript
          ? "Для этой встречи нет анализа голосов — число применится, когда расшифруете заново."
          : "",
      );
      return;
    }
    setReclustering(true);
    setNotice("");
    try {
      const t = await api.reclusterSpeakers(meeting.id, v === "auto" ? null : Number(v));
      // Номера голосов поменялись — старые подписи «Спикер N» к ним не относятся.
      const kept: SpeakerLabels = {};
      for (const [k, val] of Object.entries(labels)) if (!/^spk\d+$/.test(k)) kept[k] = val;
      setLbls(kept);
      saveLabels(meeting.id, kept);
      setSavedTranscript(t);
    } catch (e) {
      setError(String(e));
    } finally {
      setReclustering(false);
    }
  };

  const mergeVoice = async (from: string, into: string) => {
    if (!transcript) return;
    const merged = mergeSpeakers(transcript, from, into);
    const { transcript: t, labels: l } = renumberSpeakers(merged, labels);
    try {
      if (!await persist(t)) return;
      setLbls(l);
      saveLabels(meeting.id, l);
    } catch (e) {
      setError(String(e));
    }
  };

  const hasTranscript = !!transcript && transcript.segments.length > 0;
  const shown = useMemo(() => (transcript ? applyPolicy(transcript, policy) : null), [transcript, policy]);

  // Соло-режим расшифровывает только микрофон одним голосом — выбор числа
  // собеседников не нужен. Вызов передаёт флаг соло в бэкенд.
  const doTranscribe = () => onTranscribe(isSolo ? 1 : speakerCountValue(), isSolo, isRoom);

  const speakerCounts = [1, 2, 3, 4, 5, 6, 7, 8];
  const changeLanguage = (v: "ru" | "en") => {
    setMeetingLanguage(meeting.id, v);
    setLang(v);
  };

  // Правка аудио — отдельный интерфейс на всё окно (из меню встречи).
  if (editorOpen) {
    return (
      <AudioEditor
        meeting={meeting}
        onClose={() => setEditorOpen(false)}
        onApplied={handleAudioApplied}
      />
    );
  }

  const aiReady = isAiConfigured(getSettings());
  const local = getSettings().whisper.engine !== "server";
  // Вкладки — когда есть что показывать; до первой расшифровки вместо них
  // приглашение расшифровать.
  const hasReports = Object.values(reports).some(Boolean);
  const hasTabs = hasTranscript || hasReports;
  const hasVoicesTab = hasTranscript && !isSolo;
  const shownTab: Tab = tab === "voices" && !hasVoicesTab ? "transcript" : tab;
  // Уже расшифровывали, но реплик нет: тишина, не тот язык или всё удалено.
  const emptyResult = !!transcript && !hasTranscript;
  const startCard = (
    <section className="group">
      <div className="grp">
        <div className="cell start-head">
          <div className="cell-text">
            <span className="cell-title">{emptyResult ? "В расшифровке нет ни одной реплики" : "Эта встреча ещё не расшифрована"}</span>
            <span className="cell-sub">
              {emptyResult
                ? "Послушайте запись: если речь есть, проверьте язык разговора и расшифруйте ещё раз."
                : local
                  ? "Всё происходит на этом компьютере, запись никуда не отправляется."
                  : "Запись уйдёт на ваш сервер ИИ: так выбрано в настройках распознавания."}
            </span>
          </div>
        </div>
        {isSolo ? (
          <Cell title="Заметка для себя">
            <span className="cell-value">один голос</span>
          </Cell>
        ) : (
          <Cell title={allVoices ? "Сколько голосов" : "Сколько собеседников"} htmlFor="start-count">
            <select
              id="start-count"
              className="select speaker-count"
              value={speakerSel}
              onChange={(e) => updateSpeakerSel(e.target.value)}
              title="Для разделения говорящих"
            >
              <option value="auto">Определить</option>
              {speakerCounts.map((n) => (
                <option key={n} value={String(n)}>
                  {allVoices
                    ? `${n} ${plural(n, "голос", "голоса", "голосов")}`
                    : `${n} ${plural(n, "собеседник", "собеседника", "собеседников")}`}
                </option>
              ))}
            </select>
          </Cell>
        )}
        <Cell title="Язык разговора" htmlFor="start-lang">
          <select
            id="start-lang"
            className="select speaker-count meeting-lang"
            value={lang}
            onChange={(e) => changeLanguage(e.target.value === "en" ? "en" : "ru")}
          >
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </Cell>
      </div>
      <button type="button" className="btn primary large" onClick={doTranscribe}>
        Расшифровать
      </button>
    </section>
  );
  const closeMenu = () => setMenuPage(null);
  const pick = (run: () => void) => () => {
    closeMenu();
    run();
  };
  const report = reports[reportKind];

  const progressCard = (
    <section className="grp work" role="status">
      <p className="work-title">
        {stageLabel}
        <span className="num">{Math.round(percent)}%</span>
      </p>
      <div className="progress">
        <div className="progress-bar" style={{ width: `${percent}%` }} />
      </div>
      <p className="cell-sub">
        {total > 0 ? `Фрагмент ${done} из ${total}. ` : ""}
        {downloading
          ? "Модель скачивается один раз, дальше всё работает без интернета."
          : "Можно открыть другие встречи, расшифровка не прервётся."}
      </p>
    </section>
  );

  const notesCard = (
    <Group title="Заметки">
      <textarea
        className="cell-area"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={saveNotes}
        rows={Math.min(10, Math.max(1, notes.split("\n").length))}
        placeholder="Что важно не забыть"
        aria-label="Заметки к встрече"
      />
    </Group>
  );

  const metaParts = [longDate(meeting.created_at), humanDuration(duration || meeting.duration_secs), participants.trim(), topic.trim()].filter(Boolean);

  return (
    <div className="mv">
      <header className="mv-head">
        <div className="mv-name">
          <input
            className="mv-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveMeta}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            placeholder="Без названия"
            aria-label="Название встречи"
          />
          <button type="button" className="mv-meta" onClick={() => setDetails(true)} title="Участники, тема, заметки">
            {metaParts.map((part, i) => (
              <span key={i}>{part}</span>
            ))}
            {!participants.trim() && !topic.trim() && <span className="mv-add">Добавить участников</span>}
          </button>
        </div>
        {editing ? (
          <div className="btn-row">
            <button type="button" className="btn" onClick={cancelEdit}>
              Отмена
            </button>
            <button type="button" className="btn primary" onClick={() => void saveEdit()}>
              Сохранить
            </button>
          </div>
        ) : (
          <>
            {hasTabs && shownTab === "summary" && (
              <CopyButton
                key={reportKind}
                // Инструкцию для ИИ с разметкой копирует кнопка в самом отчёте.
                text={() => stripMarkdown(report ?? "")}
                title={`Скопировать: ${REPORT_META[reportKind].title}`}
                disabled={!report}
              />
            )}
            {hasTranscript && !transcribing && shownTab === "transcript" && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={startEdit}
                  title="Править всю стенограмму"
                  aria-label="Редактировать расшифровку"
                >
                  <PencilLine aria-hidden="true" />
                </button>
                <CopyButton text={() => transcriptToPlain(shown!, nameOf)} title="Скопировать стенограмму" />
              </>
            )}
            {hasTabs && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowExport(true)}
                title="Экспорт: Word, Markdown, текст, субтитры"
                aria-label="Экспорт"
              >
                <Share aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              ref={menuBtn}
              className="icon-btn"
              onClick={() => setMenuPage((m) => (m ? null : "main"))}
              title="Ещё"
              aria-label="Действия с этой встречей"
              aria-haspopup="menu"
              aria-expanded={menuPage !== null}
            >
              <Ellipsis aria-hidden="true" />
            </button>
          </>
        )}
      </header>

      {menuPage && (
        <Menu anchor={menuBtn.current} label="Действия с этой встречей" onClose={closeMenu}>
          {menuPage === "folder" ? (
            <FolderItems
              meeting={meeting}
              collections={collections}
              onBack={() => setMenuPage("main")}
              onPick={(folder) => {
                closeMenu();
                if ((meeting.collection ?? "") !== folder) void onMove?.(folder);
              }}
            />
          ) : menuPage === "tracks" ? (
            <>
              <MenuBack onSelect={() => setMenuPage("main")}>Скачать одну дорожку</MenuBack>
              <MenuSeparator />
              <MenuItem icon={Download} onSelect={pick(() => void downloadAudio("mic.wav", "Я"))}>
                Мой голос
              </MenuItem>
              <MenuItem icon={Download} onSelect={pick(() => void downloadAudio("system.wav", "Собеседник"))}>
                Собеседник
              </MenuItem>
            </>
          ) : menuPage === "lang" ? (
            <>
              <MenuBack onSelect={() => setMenuPage("main")}>Язык разговора</MenuBack>
              <MenuSeparator />
              <MenuItem checked={lang === "ru"} onSelect={pick(() => changeLanguage("ru"))}>
                Русский
              </MenuItem>
              <MenuItem checked={lang === "en"} onSelect={pick(() => changeLanguage("en"))}>
                English
              </MenuItem>
              {hasTranscript && <p className="menu-note">Подействует, когда расшифруете заново.</p>}
            </>
          ) : (
            <>
              <MenuItem icon={PencilLine} onSelect={pick(() => setDetails(true))}>
                Название и участники…
              </MenuItem>
              {onMove && (
                <MenuItem icon={Folder} submenu onSelect={() => setMenuPage("folder")}>
                  В папку
                </MenuItem>
              )}
              <MenuSeparator />
              {isImported ? (
                <MenuItem icon={AudioLines} onSelect={pick(() => void downloadAudio("audio.wav", "запись"))}>
                  Скачать запись
                </MenuItem>
              ) : (
                <>
                  <MenuItem
                    icon={AudioLines}
                    title="Вы и собеседник на одной дорожке (WAV)"
                    onSelect={pick(() => void downloadAudio("merged.wav", "весь разговор"))}
                  >
                    Скачать весь разговор
                  </MenuItem>
                  <MenuItem icon={Download} submenu onSelect={() => setMenuPage("tracks")}>
                    Скачать одну дорожку
                  </MenuItem>
                </>
              )}
              <MenuItem icon={FolderOpen} title="Дорожки, весь разговор и расшифровка" onSelect={pick(() => void openFolder())}>
                Открыть папку встречи
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={Scissors}
                disabled={transcribing}
                title={transcribing ? "Будет доступно после расшифровки" : undefined}
                onSelect={pick(() => setEditorOpen(true))}
              >
                Вырезать из записи…
              </MenuItem>
              {hasTranscript && (
                <MenuItem icon={Replace} onSelect={pick(() => setFixesOpen(true))}>
                  Заменить слово везде…
                </MenuItem>
              )}
              {hasTranscript && aiReady && (
                <MenuItem
                  icon={WandSparkles}
                  disabled={transcribing || aiFix.running || refine.running}
                  title="Слова, термины и пунктуация по смыслу. На сервер ИИ уходит только текст, всё можно вернуть"
                  onSelect={pick(() => {
                    setTab("transcript");
                    startAiFix();
                  })}
                >
                  Исправить текст с ИИ
                </MenuItem>
              )}
              <MenuItem icon={Languages} submenu hint={lang === "en" ? "English" : "Русский"} onSelect={() => setMenuPage("lang")}>
                Язык разговора
              </MenuItem>
              {hasTranscript && (
                <MenuItem
                  icon={RefreshCw}
                  disabled={transcribing}
                  title="Правки реплик и дописанные реплики сохранятся. Прежние отчёты уберутся — их нужно создать заново"
                  onSelect={pick(() => {
                    setTab("transcript");
                    doTranscribe();
                  })}
                >
                  Расшифровать заново
                </MenuItem>
              )}
              {onDelete && (
                <>
                  <MenuSeparator />
                  <MenuItem icon={Trash2} danger onSelect={pick(() => setConfirmDelete(true))}>
                    Удалить встречу…
                  </MenuItem>
                </>
              )}
            </>
          )}
        </Menu>
      )}

      <PlayerBar
        playing={playing}
        waiting={playing && !mediaReady}
        time={time}
        duration={duration || meeting.duration_secs}
        ready={duration > 0}
        rate={rate}
        wave={wave}
        transcript={transcript}
        onToggle={togglePlay}
        onSeek={seek}
        onRate={changeRate}
        onAddTurn={hasTranscript && !transcribing && !editing && shownTab === "transcript" ? addAtPlayhead : undefined}
      />
        <audio
          ref={micRef}
          src={micUrl || undefined}
          onTimeUpdate={() => {
            const mic = micRef.current;
            if (!mic) return;
            setTime(mic.currentTime);
            // Конец образца голоса — пауза.
            if (stopAtRef.current !== null && mic.currentTime >= stopAtRef.current) {
              stopAtRef.current = null;
              mic.pause();
              sysRef.current?.pause();
              setPlaying(false);
            }
          }}
          onLoadedMetadata={() => {
            const d = micRef.current?.duration;
            if (d && Number.isFinite(d)) setDuration(d);
            micReadyRef.current = true;
            tracksReady();
          }}
          onError={() => {
            wantPlayRef.current = false;
            setPlaying(false);
            if (micUrl && micRef.current) logError(`audio ${meeting.id}`, mediaState(micRef.current));
            if (micUrl) setError("Не удалось загрузить звуковую дорожку.");
          }}
          onEnded={() => { sysRef.current?.pause(); setPlaying(false); }}
          preload="metadata"
        />
        <audio
          ref={sysRef}
          src={sysUrl || undefined}
          preload="metadata"
          onLoadedMetadata={() => {
            sysReadyRef.current = true;
            tracksReady();
          }}
          onError={() => {
            // Без дорожки собеседника — играет хотя бы своя.
            if (!sysUrl || !sysRef.current) return;
            logError(`audio system ${meeting.id}`, mediaState(sysRef.current));
            sysReadyRef.current = true;
            tracksReady();
          }}
        />

      {shownErrors.map((text) => (
        <div className="banner mv-banner" key={text} aria-live="polite">
          <span>{text}</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => openBugReport({ title: "Ошибка во встрече", what: text })}
          >
            Сообщить об ошибке
          </button>
          <CopyLogButton className="link-btn" />
        </div>
      ))}

      {hasTabs ? (
        <>
          <div className="tabs">
            <Segmented
              label="Разделы встречи"
              role="tablist"
              className="wide"
              value={shownTab}
              onChange={setTab}
              disabled={editing}
              options={[
                { value: "summary", label: "Итоги" },
                { value: "transcript", label: "Стенограмма" },
                ...(hasVoicesTab ? [{ value: "voices" as const, label: "Голоса" }] : []),
              ]}
            />
          </div>

          {/* Вкладки не размонтируются: черновики и ответ ИИ не теряются. */}
          <div className="pane" role="tabpanel" aria-label="Итоги" hidden={shownTab !== "summary"}>
            <AiPanel
              meeting={meeting}
              labels={labels}
              hasTranscript={hasTranscript}
              reports={reports}
              onReport={(kind, text) => setReports((r) => ({ ...r, [kind]: text }))}
              onMetaSaved={onMetaSaved}
              kind={reportKind}
              onKind={setReportKind}
              notes={notesCard}
            />
          </div>

          <div className="pane" role="tabpanel" aria-label="Стенограмма" hidden={shownTab !== "transcript"}>
            <div className="scroll">
              <article className="page">
                {transcribing ? (
                  progressCard
                ) : !hasTranscript && !editing ? (
                  startCard
                ) : (
                  <>
                    {notice && <p className="status-line">{notice}</p>}
                    {aiFix.running ? (
                      <div className="status-line" role="status">
                        <span className="spinner" aria-hidden="true" />
                        ИИ исправляет ошибки распознавания{aiFix.total > 0 ? `: ${aiFix.done} из ${aiFix.total}` : "…"}
                      </div>
                    ) : aiFix.undo ? (
                      <div className="status-line">
                        {aiFix.changed !== null ? `ИИ исправил реплик: ${aiFix.changed}` : "Текст исправлен ИИ"}
                        <button type="button" className="link-btn" onClick={() => void undoAiFix()}>
                          Вернуть как было
                        </button>
                      </div>
                    ) : aiFix.changed === 0 ? (
                      <div className="status-line">ИИ проверил расшифровку и ошибок не нашёл</div>
                    ) : null}
                    {refine.running ? (
                      <div className="status-line" role="status">
                        <span className="spinner" aria-hidden="true" />
                        Уточняю трудные места{refine.total > 0 ? `: ${refine.done} из ${refine.total}` : ""}
                        {refine.improved > 0 ? `, улучшено ${refine.improved}` : ""}
                        <button type="button" className="link-btn" onClick={stopRefine}>
                          Остановить
                        </button>
                      </div>
                    ) : refine.pending > 0 ? (
                      <div className="status-line">
                        Осталось уточнить трудных мест: {refine.pending}
                        <button type="button" className="link-btn" onClick={startRefine}>
                          Продолжить
                        </button>
                      </div>
                    ) : null}
                    <TranscriptView
                      transcript={editing ? draft : shown}
                      activeIndex={activeIndex}
                      labels={labels}
                      onSeek={seek}
                      editing={editing}
                      speakerOptions={speakers}
                      onEditText={editText}
                      onEditSpeaker={editSpeaker}
                      onReassign={isSolo ? undefined : reassign}
                      onSaveText={saveText}
                      getEditBase={() => savedAtRender}
                      getEditDraft={() => uiTranscript.current}
                      rawText={(i) => transcript?.segments[i]?.text ?? ""}
                      gaps={gaps}
                      onPlayRange={playSample}
                      onRecognizeGap={recognizeGap}
                      onAddManual={addManual}
                      onAddAfter={addAfter}
                      openRequest={openRequest}
                      whyMissed={whyMissed}
                      onDeleteSegment={deleteSegment}
                    />
                  </>
                )}
              </article>
            </div>
          </div>

          {hasVoicesTab && (
            <div className="pane" role="tabpanel" aria-label="Голоса" hidden={shownTab !== "voices"}>
              <div className="scroll">
                <article className="page">
                  {notice && <p className="status-line">{notice}</p>}
                  <SpeakersPanel
                    transcript={transcript!}
                    labels={labels}
                    recorded={!allVoices}
                    count={speakerSel}
                    canRecluster={hasVoices}
                    busy={reclustering || transcribing}
                    onRename={updateLabel}
                    onCount={changeCount}
                    onMerge={mergeVoice}
                    onPlaySample={playSample}
                  />
                </article>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="scroll">
          <article className="page">
            {transcribing ? (
              progressCard
            ) : loaded || meeting.status === "recorded" ? (
              startCard
            ) : null}
            {notesCard}
          </article>
        </div>
      )}

      {details && (
        <MeetingEditDialog
          meeting={{ ...meeting, title, participants, topic, notes }}
          focus="title"
          onCancel={() => setDetails(false)}
          onSave={saveDetails}
        />
      )}
      {fixesOpen && (
        <Sheet label="Заменить слово везде" onClose={fixesBusy ? undefined : () => setFixesOpen(false)}>
          <MeetingCorrections
            id={meeting.id}
            disabled={transcribing || editing || refine.running || aiFix.running}
            onClose={() => setFixesOpen(false)}
            onBusy={setFixesBusy}
          />
        </Sheet>
      )}
      {confirmDelete && (
        <ConfirmDialog
          message="Удалить эту встречу? Запись и расшифровка будут стёрты безвозвратно."
          onConfirm={() => {
            setConfirmDelete(false);
            onDelete?.();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      {showExport && (
        <ExportModal
          meeting={meeting}
          transcript={shown}
          reports={reports}
          nameOf={nameOf}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
}
