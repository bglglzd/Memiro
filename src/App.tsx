import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { getSettings, isAiConfigured } from "./settings";
import { resolveProcesses } from "./autorecord";
import { pickNewRecordings, speakerPref, tidyTargets } from "./autotranscribe";
import type { Collection, Meeting, TranscribeState, TrackLevels } from "./types";
import { getLabels, setLabels } from "./labels";
import { Sidebar } from "./components/Sidebar";
import { MemiroMark } from "./components/MemiroMark";
import { MeetingView } from "./components/MeetingView";
import { RecordingMonitor } from "./components/RecordingMonitor";
import { SettingsPage } from "./components/SettingsPage";
import { ImportModal } from "./components/ImportModal";
import { findUpdate, UPDATE_INTERVAL_MS } from "./updater";
import type { UpdateInfo } from "./updater";
import { UpdateDialog } from "./components/UpdateDialog";
import type { MeetingPatch } from "./components/MeetingEditDialog";
import { runAutoAi, runAutoCorrect, titleIsAuto } from "./aiauto";
import { logError, logTrail } from "./log";
import { AI_MODEL_EVENT, syncServerModel } from "./aimodel";
import type { AiModelChange } from "./aimodel";
import { useAppMenu } from "./appmenu";
import { BugReportModal } from "./components/BugReportModal";
import { MacSetup, macSetupPending } from "./components/MacSetup";
import { BUG_REPORT_EVENT } from "./bugreport";
import type { BugDraft } from "./bugreport";
import { isMac, platform } from "./platform";
import { useWindowHotkey } from "./hotkey";
import { openSettings, SETTINGS_OPEN_EVENT } from "./navigation";
import type { SettingsTab } from "./navigation";
import { Info, Menu as MenuIcon, ShieldCheck, TriangleAlert, X } from "lucide-react";

type ProgressEvent = {
  id: string;
  stage: string;
  percent: number;
  done: number;
  total: number;
};

export default function App() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  // Итог действия со списком (объединение, папки): текст и вид.
  const [listNote, setListNote] = useState<{ text: string; warn?: boolean } | null>(null);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Открытый раздел настроек (вместо встречи); null — настройки закрыты.
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<TrackLevels>({ mic: 0, system: 0 });
  const [showImport, setShowImport] = useState(false);
  // Боковая панель как выезжающее меню на узких экранах (телефон).
  const [navOpen, setNavOpen] = useState(false);
  // Идёт запись заметки «для себя» (кнопка с микрофоном) — один голос.
  const [solo, setSolo] = useState(false);
  // Состояние расшифровок по id — живёт на уровне приложения.
  const [trans, setTrans] = useState<Record<string, TranscribeState>>({});
  const transRef = useRef(trans);
  transRef.current = trans;

  const refresh = useCallback(async () => {
    setMeetings(await api.listMeetings());
    setCollections(await api.listCollections().catch(() => []));
    const st = await api.recordingState();
    setRecording(st.recording);
    setPaused(st.paused);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Обновления: проверка при запуске и каждые 6 часов. Найдено — спрашиваем;
  // «Позже» откладывает эту версию до следующего запуска.
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [skipped, setSkipped] = useState<string | null>(null);
  const skippedRef = useRef<string | null>(null);
  skippedRef.current = skipped;
  const checkUpdates = useCallback(async (manual = false) => {
    const u = await findUpdate();
    if (u && (manual || u.version !== skippedRef.current)) setUpdate(u);
    return u;
  }, []);
  // Модель на ИИ-сервере: сверяем при запуске и вместе с проверкой обновлений.
  const [modelNote, setModelNote] = useState<AiModelChange | null>(null);
  useEffect(() => {
    if (!listNote) return;
    const t = setTimeout(() => setListNote(null), 9000);
    return () => clearTimeout(t);
  }, [listNote]);
  useEffect(() => {
    const on = (e: Event) => setModelNote((e as CustomEvent<AiModelChange>).detail);
    window.addEventListener(AI_MODEL_EVENT, on);
    return () => window.removeEventListener(AI_MODEL_EVENT, on);
  }, []);
  useEffect(() => {
    if (!modelNote) return;
    const t = setTimeout(() => setModelNote(null), 12000);
    return () => clearTimeout(t);
  }, [modelNote]);

  // Запись стартовала неполной (macOS без доступа к системному звуку).
  const [recWarn, setRecWarn] = useState<string | null>(null);
  useEffect(() => {
    const un = listen<string>("recording-warning", (e) => setRecWarn(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const warn = listen<string>("recording-capture-warning", (e) => {
      setListNote({ text: `Предупреждение захвата: ${e.payload}`, warn: true });
    });
    // Расшифровка сохранена, но голоса не разделились (нет моделей, сбой).
    const transcribeWarn = listen<string>("transcribe-warning", (e) => {
      setListNote({ text: e.payload, warn: true });
    });
    const error = listen<string>("recording-error", (e) => {
      setListNote({ text: `Ошибка записи: ${e.payload}`, warn: true });
      void refresh().catch(() => {});
    });
    return () => {
      warn.then((f) => f());
      error.then((f) => f());
      transcribeWarn.then((f) => f());
    };
  }, [refresh]);

  // Mac: «Подготовка» при первом запуске (разрешения по шагам) и из Настроек.
  const [macSetup, setMacSetup] = useState(() => isMac && macSetupPending());
  useEffect(() => {
    const on = () => setMacSetup(true);
    window.addEventListener("memiro-mac-setup", on);
    return () => window.removeEventListener("memiro-mac-setup", on);
  }, []);

  // «Сообщить об ошибке» — из сайдбара, настроек, меню, трея и баннеров ошибок.
  const [bug, setBug] = useState<Partial<BugDraft> | null>(null);
  useEffect(() => {
    const on = (e: Event) => setBug((e as CustomEvent<Partial<BugDraft>>).detail ?? {});
    window.addEventListener(BUG_REPORT_EVENT, on);
    return () => window.removeEventListener(BUG_REPORT_EVENT, on);
  }, []);
  useAppMenu("bug", () => setBug({}));

  // Строка меню macOS.
  useAppMenu("settings", () => openSettings("rec"));
  useEffect(() => {
    const on = (e: Event) => {
      setNavOpen(false);
      setSettingsTab((e as CustomEvent<SettingsTab>).detail ?? "rec");
    };
    window.addEventListener(SETTINGS_OPEN_EVENT, on);
    return () => window.removeEventListener(SETTINGS_OPEN_EVENT, on);
  }, []);
  useAppMenu("updates", () => void checkUpdates(true));
  useAppMenu("import", () => {
    if (!recording) setShowImport(true);
  });

  useEffect(() => {
    void checkUpdates();
    void syncServerModel();
    const id = setInterval(() => {
      void checkUpdates();
      void syncServerModel();
    }, UPDATE_INTERVAL_MS);
    const onManual = () => void checkUpdates(true);
    window.addEventListener("memiro-check-updates", onManual);
    return () => {
      clearInterval(id);
      window.removeEventListener("memiro-check-updates", onManual);
    };
  }, [checkUpdates]);

  // При запуске применяем сохранённые настройки записи: горячую клавишу
  // (бэкенд по умолчанию ставит Ctrl+Shift+R) и конфиг авто-записи звонков.
  useEffect(() => {
    const s = getSettings();
    api
      .updateHotkey(s.hotkey)
      .catch(() => {})
      .then(() => {
        // Linux, Wayland: согласие дано раньше, система второй раз не спросит.
        if (platform === "linux" && s.hotkey && s.hotkeyEverywhere) return api.hotkeyEverywhere(true);
      })
      .catch(() => {});
    api.setNotifications(s.notifications).catch(() => {});
    api
      .setAutorecord(
        s.autoRecord.enabled,
        resolveProcesses(s.autoRecord.apps),
        s.autoRecord.autoStop,
        s.autoRecord.startDelaySecs,
        s.autoRecord.minKeepSecs,
      )
      .catch(() => {});
  }, []);

  useWindowHotkey();

  useAppMenu("solo", () => {
    if (!recording) void handleStart(true);
  });

  // Сброс таймера при старте новой записи (false → true).
  useEffect(() => {
    if (recording) setElapsed(0);
    else setSolo(false);
  }, [recording]);

  // Таймер записи: тикает, пока идёт запись и она не на паузе.
  useEffect(() => {
    if (!recording || paused) return;
    const id = setInterval(() => setElapsed((p) => p + 1), 1000);
    return () => clearInterval(id);
  }, [recording, paused]);

  // Живые уровни дорожек: опрос, пока идёт запись и не на паузе.
  useEffect(() => {
    if (!recording || paused) return;
    const id = setInterval(async () => {
      try {
        setLevels(await api.recordingLevels());
      } catch {
        /* бэкенд недоступен — молча пропускаем кадр */
      }
    }, 60);
    return () => clearInterval(id);
  }, [recording, paused]);

  // Прогресс расшифровки из бэкенда. mic → 0–50%, system → 50–100%.
  useEffect(() => {
    const un = listen<ProgressEvent>("transcribe-progress", (e) => {
      const { id, stage, percent, done, total } = e.payload;
      setTrans((t) => ({
        ...t,
        [id]: { ...t[id], running: true, percent, stage, done, total, error: undefined },
      }));
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  const startTranscription = useCallback(
    async (id: string, speakerCount: number | null, soloFlag: boolean, totalVoices = false) => {
      setTrans((t) => ({ ...t, [id]: { running: true, percent: 0 } }));
      try {
        await api.transcribe(id, getSettings().whisper, speakerCount, soloFlag, totalVoices);
      } catch (e) {
        setTrans((t) => ({
          ...t,
          [id]: { running: false, percent: 0, error: String(e) },
        }));
        return;
      }
      setTrans((t) => ({
        ...t,
        [id]: { running: false, percent: 100, doneToken: (t[id]?.doneToken ?? 0) + 1 },
      }));
      // Шаги после расшифровки пишутся в 3uxo.log: если ИИ не сработал, по
      // логу видно, на каком шаге всё остановилось. Обновление списка не
      // держит ИИ: шаги идут независимо от него.
      const tag = `after transcribe ${id}`;
      logTrail(`${tag}: start`);
      const refreshed = refresh().catch((e) => logError(`${tag}: refresh`, e));
      // Текст остаётся таким, каким его распознал движок (фоновое
      // уточнение не запускается). ИИ-корректура — только если её включили.
      void runAutoCorrect(id);
      // ИИ сам придумывает заголовок и подводит итоги (если подключён).
      const m = await api.getMeeting(id).catch((e) => {
        logError(`${tag}: get meeting`, e);
        return null;
      });
      if (m) {
        void runAutoAi(m)
          .then((changed) => {
            if (changed) return refresh();
          })
          .catch((e) => logError(`${tag}: auto ai`, e));
      } else {
        logTrail(`${tag}: meeting not found, AI skipped`);
      }
      await refreshed;
    },
    [refresh],
  );

  // Расшифровка сразу после остановки записи (кнопка, горячая клавиша, трей,
  // авто-стоп): по очереди, затем сводная запись в папке встречи.
  const sessionStart = useRef(Date.now() - 5000);
  const autoStarted = useRef(new Set<string>());
  const autoBusy = useRef(false);
  const transcribeNewRecordings = useCallback(async () => {
    const s = getSettings();
    // Распознавание на сервере отправляет звук — только по явному нажатию.
    if (s.autoTranscribe === false || s.whisper.engine === "server" || autoBusy.current) return;
    autoBusy.current = true;
    try {
      for (;;) {
        const next = pickNewRecordings(await api.listMeetings(), sessionStart.current, autoStarted.current)[0];
        if (!next) break;
        autoStarted.current.add(next.id);
        if (transRef.current[next.id]?.running) continue;
        const isSolo = localStorage.getItem(`3uxo.solo.${next.id}`) === "1";
        await startTranscription(next.id, isSolo ? 1 : speakerPref(next.id), isSolo);
        void api.mergedAudio(next.id).catch(() => {});
      }
    } catch {
      /* список недоступен — пользователь запустит расшифровку вручную */
    } finally {
      autoBusy.current = false;
    }
  }, [startTranscription]);

  // События старта/стопа по горячей клавише / трею.
  useEffect(() => {
    const un = listen<boolean>("recording-changed", (e) => {
      void refresh();
      if (e.payload === false) void transcribeNewRecordings();
    });
    return () => {
      un.then((f) => f());
    };
  }, [refresh, transcribeNewRecordings]);

  // «Привести в порядок»: старые записи без расшифровки — расшифровать (после
  // этого ИИ сам даст название и итоги), расшифрованные без названия — назвать.
  const [tidyBusy, setTidyBusy] = useState(false);
  const tidy = tidyTargets(meetings, titleIsAuto);
  const canName = isAiConfigured(getSettings()) && getSettings().aiAuto.title;
  // Распознавание на сервере отправляет звук: пачкой старые записи не шлём —
  // только по одной, кнопкой во встрече.
  const tidyLocal = getSettings().whisper.engine !== "server";
  const runTidy = useCallback(async () => {
    if (tidyBusy) return;
    setTidyBusy(true);
    try {
      const t = tidyTargets(await api.listMeetings(), titleIsAuto);
      if (canName) {
        for (const m of t.name) {
          if (await runAutoAi(m)) await refresh();
        }
      }
      for (const m of tidyLocal ? t.transcribe : []) {
        // Встречу могли уже расшифровать вручную, пока шла очередь.
        if (transRef.current[m.id]?.running) continue;
        const fresh = await api.getMeeting(m.id).catch(() => null);
        if (!fresh || fresh.status !== "recorded") continue;
        autoStarted.current.add(m.id);
        const isSolo = localStorage.getItem(`3uxo.solo.${m.id}`) === "1";
        await startTranscription(m.id, isSolo ? 1 : speakerPref(m.id), isSolo);
        void api.mergedAudio(m.id).catch(() => {});
      }
    } catch (e) {
      setListNote({ text: `Не удалось привести записи в порядок: ${String(e)}`, warn: true });
    } finally {
      setTidyBusy(false);
      await refresh().catch(() => {});
    }
  }, [tidyBusy, canName, tidyLocal, refresh, startTranscription]);

  const handleStart = async (note = false) => {
    try {
      const id = await api.startRecording();
      // Заметку «для себя» помечаем соло (фронт читает это при расшифровке —
      // ключ в стиле 3uxo.speakers.*/3uxo.labels.*).
      if (note && id) localStorage.setItem(`3uxo.solo.${id}`, "1");
      setSolo(note);
      setSettingsTab(null);
      setNavOpen(false);
      setRecording(true);
      setPaused(false);
    } catch (error) {
      setListNote({ text: `Не удалось начать запись: ${String(error)}`, warn: true });
    } finally {
      await refresh().catch(() => {});
    }
  };

  const handleStop = async () => {
    try {
      const m = await api.stopRecording();
      setRecording(false);
      setPaused(false);
      if (m?.id) setSelectedId(m.id);
      void transcribeNewRecordings();
    } catch (error) {
      setListNote({ text: `Не удалось сохранить запись: ${String(error)}`, warn: true });
    } finally {
      setRecWarn(null);
      await refresh().catch(() => {});
    }
  };

  const handlePause = async () => {
    try {
      await api.pauseRecording();
      setPaused(true);
    } catch (error) {
      setListNote({ text: `Не удалось приостановить запись: ${String(error)}`, warn: true });
    } finally {
      await refresh().catch(() => {});
    }
  };

  const handleResume = async () => {
    try {
      await api.resumeRecording();
      setPaused(false);
    } catch (error) {
      setListNote({ text: `Не удалось продолжить запись: ${String(error)}`, warn: true });
    } finally {
      await refresh().catch(() => {});
    }
  };

  const handleImported = async (id: string) => {
    await refresh();
    setSelectedId(id);
    setShowImport(false);
    setSettingsTab(null); // импорт из меню Mac поверх настроек
  };

  // Правка встречи из меню «⋯» в списке.
  const handleEdit = async (id: string, patch: MeetingPatch) => {
    await api.updateMeetingMeta(id, patch.title, patch.participants, patch.topic);
    await api.updateMeetingNotes(id, patch.notes);
    if (patch.title !== meetings.find((m) => m.id === id)?.title) {
      localStorage.setItem(`3uxo.titleEdited.${id}`, "1");
    }
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await api.deleteMeeting(id);
    if (selectedId === id) setSelectedId(null);
    await refresh();
  };

  // ── Папки и объединение записей ──
  const listAction = async (run: () => Promise<unknown>, fail: string) => {
    try {
      await run();
    } catch (e) {
      setListNote({ text: `${fail}: ${String(e)}`, warn: true });
    }
    await refresh();
  };
  const handleMerge = async (ids: string[]) => {
    try {
      const merged = await api.mergeMeetings(ids);
      // Имена голосов и режим «я один» — от исходных записей.
      const labels = ids.reduce((acc, id) => ({ ...getLabels(id), ...acc }), {});
      if (Object.keys(labels).length) setLabels(merged.id, labels);
      if (ids.every((id) => localStorage.getItem(`3uxo.solo.${id}`) === "1")) {
        localStorage.setItem(`3uxo.solo.${merged.id}`, "1");
      }
      await refresh();
      setSelectedId(merged.id);
      setListNote({
        text:
          merged.status === "transcribed"
            ? `Объединено записей: ${ids.length}. Расшифровки сшиты — исходные записи остались в списке.`
            : `Объединено записей: ${ids.length}. Расшифруйте новую встречу целиком — исходные записи остались в списке.`,
      });
    } catch (e) {
      setListNote({ text: `Не удалось объединить записи: ${String(e)}`, warn: true });
    }
  };

  const selected = meetings.find((m) => m.id === selectedId) ?? null;

  return (
    <div className="app">
      <button
        className="nav-toggle"
        aria-label={navOpen ? "Закрыть меню" : "Меню"}
        onClick={() => setNavOpen((v) => !v)}
      >
        {navOpen ? <X aria-hidden="true" /> : <MenuIcon aria-hidden="true" />}
      </button>

      <Sidebar
        meetings={meetings}
        activeId={selectedId}
        recording={recording}
        paused={paused}
        elapsed={elapsed}
        progress={trans}
        open={navOpen}
        onStart={() => void handleStart()}
        onStartNote={() => void handleStart(true)}
        onStop={handleStop}
        onPause={handlePause}
        onResume={handleResume}
        onImport={() => {
          setNavOpen(false);
          setShowImport(true);
        }}
        onSelect={(id) => {
          setSelectedId(id);
          setNavOpen(false);
        }}
        onDelete={handleDelete}
        tidy={{ transcribe: tidyLocal ? tidy.transcribe.length : 0, name: canName ? tidy.name.length + (tidyLocal ? tidy.nameLater.length : 0) : 0, busy: tidyBusy, onRun: () => void runTidy() }}
        onEdit={handleEdit}
        collections={collections}
        onCreateFolder={(name) => listAction(() => api.createCollection(name), "Не удалось создать папку")}
        onRenameFolder={(id, name) => listAction(() => api.renameCollection(id, name), "Не удалось переименовать папку")}
        onDeleteFolder={(id) => listAction(() => api.deleteCollection(id), "Не удалось удалить папку")}
        onMove={(id, c) => listAction(() => api.setMeetingCollection(id, c), "Не удалось переложить встречу")}
        onMerge={handleMerge}
        settings={settingsTab}
        onSettings={(tab) => {
          setSettingsTab(tab);
          // Узкое окно: выбор раздела закрывает панель, «Настройки» и «Встречи» — нет.
          if (tab && settingsTab) setNavOpen(false);
        }}
      />
      {navOpen && (
        <div className="nav-backdrop" onClick={() => setNavOpen(false)} />
      )}

      <main className="content">
        {isMac && <div className="mac-drag" data-tauri-drag-region />}
        {settingsTab && <SettingsPage tab={settingsTab} onClose={() => setSettingsTab(null)} />}
        {/* За настройками экран не размонтируется: черновики правок целы. */}
        <div className="screen" hidden={!!settingsTab}>
        {recording ? (
          <RecordingMonitor
            levels={levels}
            solo={solo}
            paused={paused}
            elapsed={elapsed}
            onStop={handleStop}
            onPause={handlePause}
            onResume={handleResume}
          />
        ) : selected ? (
          <MeetingView
            key={selected.id}
            meeting={selected}
            transState={trans[selected.id]}
            onTranscribe={(speakerCount, soloFlag, totalVoices) =>
              startTranscription(selected.id, speakerCount, soloFlag, totalVoices)
            }
            onMetaSaved={refresh}
            collections={collections}
            onMove={(c) => listAction(() => api.setMeetingCollection(selected.id, c), "Не удалось переложить встречу")}
            onDelete={() => void listAction(() => handleDelete(selected.id), "Не удалось удалить встречу")}
          />
        ) : (
          <div className="empty">
            <MemiroMark size={56} />
            <h2>{meetings.length ? "Выберите встречу" : "Здесь появятся ваши встречи"}</h2>
            <p>
              {meetings.length
                ? "Откройте встречу из списка или начните новую запись."
                : "Нажмите «Начать запись» перед звонком или импортируйте готовый аудиофайл."}
            </p>
            <p className="empty-private">
              <ShieldCheck aria-hidden="true" />
              <span>
                Запись, расшифровка и разделение голосов выполняются на этом компьютере. ИИ-функции
                подключаются по желанию, через ваш ключ. Открытый код.
              </span>
            </p>
          </div>
        )}
        </div>
      </main>

      <div className="toast-stack">
      {recWarn && (
        <div className="toast warn" role="alert">
          <TriangleAlert className="toast-icon" aria-hidden="true" />
          <span>
            Запись идёт только с микрофона — голоса собеседников не записываются.
            <br />
            {recWarn}
            {isMac && (
              <>
                <br />
                <button
                  className="btn toast-action"
                  onClick={() => void api.openPrivacySettings("screen").catch(() => {})}
                >
                  Открыть настройки macOS
                </button>
              </>
            )}
          </span>
          <button className="toast-close" onClick={() => setRecWarn(null)} aria-label="Закрыть">
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      {listNote && (
        <div className={listNote.warn ? "toast warn" : "toast"} role="status">
          {listNote.warn ? <TriangleAlert className="toast-icon" aria-hidden="true" /> : <Info className="toast-icon" aria-hidden="true" />}
          <span>{listNote.text}</span>
          <button className="toast-close" onClick={() => setListNote(null)} aria-label="Закрыть">
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      {modelNote && (
        <div className="toast" role="status">
          <Info className="toast-icon" aria-hidden="true" />
          <span>
            Модель ИИ на сервере обновилась: <b>{modelNote.from}</b> → <b>{modelNote.to}</b>.
            Memiro переключился на новую.
          </span>
          <button className="toast-close" onClick={() => setModelNote(null)} aria-label="Закрыть">
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      </div>
      {update && (
        <UpdateDialog
          info={update}
          recording={recording}
          onLater={() => {
            setSkipped(update.version);
            setUpdate(null);
          }}
        />
      )}
      {bug && <BugReportModal prefill={bug} onClose={() => setBug(null)} />}
      {macSetup && <MacSetup onClose={() => setMacSetup(false)} />}
      {showImport && (
        <ImportModal
          onClose={() => setShowImport(false)}
          onImported={handleImported}
        />
      )}
    </div>
  );
}
