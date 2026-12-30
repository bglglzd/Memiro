import { useEffect, useMemo, useRef, useState } from "react";
import { Bug, Ellipsis, FolderPlus, Import, Merge, Search, Settings, X } from "lucide-react";
import type { Collection, Meeting, TranscribeState } from "../types";
import { mergeOrder, toggleSelected } from "../library";
import { getTheme, setTheme } from "../theme";
import { useHotkeyStatus } from "../hotkey";
import { RecordButton } from "./RecordButton";
import { MeetingList } from "./MeetingList";
import { Menu, MenuItem, MenuSeparator } from "./Menu";
import { Segmented } from "./ui";
import { SettingsNav } from "./SettingsPage";
import type { SettingsTab } from "../navigation";
import type { MeetingPatch } from "./MeetingEditDialog";
import { useAppMenu } from "../appmenu";
import { formatAccel, isMac } from "../platform";
import { getSettings, SETTINGS_EVENT } from "../settings";
import { openBugReport } from "../bugreport";

interface Props {
  meetings: Meeting[];
  activeId: string | null;
  recording: boolean;
  paused: boolean;
  elapsed: number;
  progress: Record<string, TranscribeState>;
  open?: boolean;
  onStart: () => void;
  onStartNote: () => void;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onImport: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string, patch: MeetingPatch) => void | Promise<void>;
  /// Открытый раздел настроек; null — список встреч.
  settings: SettingsTab | null;
  onSettings: (tab: SettingsTab | null) => void;
  collections: Collection[];
  onCreateFolder: (name: string) => void | Promise<void>;
  onRenameFolder: (id: string, name: string) => void | Promise<void>;
  onDeleteFolder: (id: string) => void | Promise<void>;
  onMove: (id: string, collection: string) => void | Promise<void>;
  /// Объединить записи (в этом порядке) в одну встречу.
  onMerge: (ids: string[]) => Promise<void>;
  /// Старые записи без расшифровки/названия: сколько и запуск «привести в порядок».
  tidy?: { transcribe: number; name: number; busy: boolean; onRun: () => void };
}

export function Sidebar(p: Props) {
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  // Новая папка: поле имени над списком.
  const [newFolder, setNewFolder] = useState<string | null>(null);
  // Объединение записей: выбранные (в порядке нажатия) и порядок склейки.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [byTime, setByTime] = useState(false);
  const [merging, setMerging] = useState(false);
  const order = mergeOrder(picked, p.meetings, byTime);
  const stopPicking = () => {
    setPicking(false);
    setPicked([]);
  };
  const doMerge = async () => {
    setMerging(true);
    try {
      await p.onMerge(order);
      stopPicking();
    } finally {
      setMerging(false);
    }
  };

  const [hotkey, setHotkey] = useState(() => getSettings().hotkey);
  const hotkeyStatus = useHotkeyStatus();
  useEffect(() => {
    const on = () => setHotkey(getSettings().hotkey);
    window.addEventListener(SETTINGS_EVENT, on);
    return () => window.removeEventListener(SETTINGS_EVENT, on);
  }, []);

  // Строка меню macOS: ⌘F — поиск, «Вид → тема».
  const focusSearch = useRef(false);
  useAppMenu("find", () => {
    if (p.settings) {
      focusSearch.current = true;
      p.onSettings(null);
    } else searchRef.current?.focus();
  });
  useEffect(() => {
    if (!p.settings && focusSearch.current) {
      focusSearch.current = false;
      searchRef.current?.focus();
    }
  }, [p.settings]);
  useAppMenu("theme", () => setTheme(getTheme() === "dark" ? "light" : "dark"));

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return p.meetings;
    return p.meetings.filter((m) =>
      `${m.title} ${m.participants} ${m.topic} ${m.notes ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [p.meetings, q]);

  const recordBar = (
    <RecordButton
      recording={p.recording}
      paused={p.paused}
      elapsed={p.elapsed}
      hotkey={formatAccel(hotkeyStatus.mode === "portal" ? (hotkeyStatus.trigger ?? "") : hotkey)}
      onStart={p.onStart}
      onStartNote={p.onStartNote}
      onStop={p.onStop}
      onPause={p.onPause}
      onResume={p.onResume}
    />
  );
  const cls = p.open ? "sidebar open" : "sidebar";

  if (p.settings) {
    return (
      <aside className={cls}>
        {isMac && <div className="mac-drag" data-tauri-drag-region />}
        <SettingsNav tab={p.settings} onTab={p.onSettings} onBack={() => p.onSettings(null)} />
        {p.recording && recordBar}
      </aside>
    );
  }

  const tidy = p.tidy && (p.tidy.transcribe > 0 || p.tidy.name > 0 || p.tidy.busy) ? p.tidy : null;

  return (
    <aside className={cls}>
      {isMac && <div className="mac-drag" data-tauri-drag-region />}
      <header className="side-head">
        <h1>Встречи</h1>
        <button type="button" className="icon-btn" onClick={p.onImport} title="Импорт записи" aria-label="Импорт записи">
          <Import aria-hidden="true" />
        </button>
        <button
          type="button"
          ref={moreRef}
          className="icon-btn"
          onClick={() => setMenu((v) => !v)}
          title="Новая папка, объединить записи"
          aria-label="Ещё"
          aria-haspopup="menu"
          aria-expanded={menu}
        >
          <Ellipsis aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => p.onSettings("rec")}
          title="Настройки"
          aria-label="Настройки"
        >
          <Settings aria-hidden="true" />
        </button>
      </header>
      {menu && (
        <Menu anchor={moreRef.current} label="Действия со списком" onClose={() => setMenu(false)}>
          <MenuItem
            icon={FolderPlus}
            onSelect={() => {
              setMenu(false);
              setNewFolder("");
            }}
          >
            Новая папка
          </MenuItem>
          <MenuItem
            icon={Merge}
            disabled={p.meetings.length < 2}
            title="Запись прерывали и продолжали: сшить части в один разговор"
            onSelect={() => {
              setMenu(false);
              setPicking(true);
              setPicked([]);
            }}
          >
            Объединить записи…
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={Bug}
            onSelect={() => {
              setMenu(false);
              openBugReport();
            }}
          >
            Сообщить об ошибке…
          </MenuItem>
        </Menu>
      )}

      <label className="search">
        <Search aria-hidden="true" />
        <input
          ref={searchRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQ("");
          }}
          placeholder="Поиск"
          aria-label="Поиск встреч"
        />
        {q && (
          <button type="button" className="search-clear" onClick={() => setQ("")} aria-label="Очистить поиск">
            <X aria-hidden="true" />
          </button>
        )}
      </label>

      <div className="meetings">
        {picking && (
          <div className="side-card pinned">
            <p>
              {picked.length === 0
                ? "Нажимайте на записи по порядку склейки: 1, 2, 3…"
                : `Выбрано: ${picked.length}. Исходные записи останутся.`}
            </p>
            <Segmented
              label="Порядок склейки"
              className="wide"
              value={byTime ? "time" : "pick"}
              onChange={(v) => setByTime(v === "time")}
              options={[
                { value: "pick", label: "По выбору" },
                { value: "time", label: "По времени" },
              ]}
            />
            <div className="btn-row end">
              <button type="button" className="btn" onClick={stopPicking} disabled={merging}>
                Отмена
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={picked.length < 2 || merging}
                onClick={() => void doMerge()}
              >
                {merging ? "Объединяю…" : "Объединить"}
              </button>
            </div>
          </div>
        )}
        {newFolder !== null && (
          <input
            className="folder-input"
            autoFocus
            value={newFolder}
            placeholder="Имя папки, затем Enter"
            aria-label="Имя новой папки"
            onChange={(e) => setNewFolder(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setNewFolder(null);
              if (e.key === "Enter") {
                void p.onCreateFolder(newFolder.trim());
                setNewFolder(null);
              }
            }}
            onBlur={() => {
              if (newFolder.trim()) void p.onCreateFolder(newFolder.trim());
              setNewFolder(null);
            }}
          />
        )}
        {tidy && !picking && (
          <div className="side-card" role="status">
            <p>
              {tidy.busy
                ? "Привожу записи в порядок…"
                : [
                    tidy.transcribe > 0 ? `Без расшифровки: ${tidy.transcribe}` : "",
                    tidy.name > 0 ? `Без названия: ${tidy.name}` : "",
                  ]
                    .filter(Boolean)
                    .join(". ")}
            </p>
            {!tidy.busy && (
              <button
                type="button"
                className="btn"
                onClick={tidy.onRun}
                title="Расшифровать старые записи по очереди и назвать встречи по содержанию. Названия, заданные вами, не меняются"
              >
                {tidy.transcribe > 0 && tidy.name > 0 ? "Расшифровать и назвать" : tidy.transcribe > 0 ? "Расшифровать все" : "Назвать"}
              </button>
            )}
          </div>
        )}
        <MeetingList
          meetings={filtered}
          activeId={p.recording ? null : p.activeId}
          progress={p.progress}
          onSelect={p.onSelect}
          onDelete={p.onDelete}
          onEdit={p.onEdit}
          collections={p.collections}
          searching={q.trim().length > 0}
          onMove={p.onMove}
          onRenameFolder={p.onRenameFolder}
          onDeleteFolder={p.onDeleteFolder}
          picking={picking}
          pickNumber={(id) => order.indexOf(id) + 1}
          onPick={(id) => setPicked((s) => toggleSelected(s, id))}
        />
      </div>

      {recordBar}
    </aside>
  );
}
