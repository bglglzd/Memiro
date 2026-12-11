import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Ellipsis, Folder, NotebookPen, PencilLine, Trash2 } from "lucide-react";
import type { Collection, Meeting, TranscribeState } from "../types";
import { humanDuration } from "../util";
import { groupByDate, groupMeetings, meetingGist, whenLabel } from "../library";
import { ConfirmDialog } from "./ConfirmDialog";
import { FolderItems } from "./FolderItems";
import { Menu, MenuItem, MenuSeparator } from "./Menu";
import { MeetingEditDialog } from "./MeetingEditDialog";
import type { MeetingPatch } from "./MeetingEditDialog";

interface Props {
  meetings: Meeting[];
  activeId?: string | null;
  progress?: Record<string, TranscribeState>;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  /// Сохранить правку встречи из меню «⋯» (название, участники, тема, заметки).
  onEdit?: (id: string, patch: MeetingPatch) => void | Promise<void>;
  /// Папки списка встреч.
  collections?: Collection[];
  /// Идёт поиск: показываем только папки с найденными встречами.
  searching?: boolean;
  onMove?: (id: string, collection: string) => void | Promise<void>;
  onRenameFolder?: (id: string, name: string) => void | Promise<void>;
  onDeleteFolder?: (id: string) => void | Promise<void>;
  /// Режим объединения: клик по записи выбирает её; номера — порядок склейки.
  picking?: boolean;
  /// Номер записи в склейке (1, 2, 3…) или 0 — не выбрана.
  pickNumber?: (id: string) => number;
  onPick?: (id: string) => void;
}

const OPEN_KEY = "3uxo.folders.closed";

function loadClosed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function MeetingList({
  meetings,
  activeId,
  progress,
  onSelect,
  onDelete,
  onEdit,
  collections = [],
  searching = false,
  onMove,
  onRenameFolder,
  onDeleteFolder,
  picking = false,
  pickNumber,
  onPick,
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Открытое меню: встречи или папки; `move` — подменю «В папку».
  const [menu, setMenu] = useState<{ kind: "meeting" | "folder"; id: string; move?: boolean } | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmFolder, setConfirmFolder] = useState<Collection | null>(null);
  const [closed, setClosed] = useState<Set<string>>(() => loadClosed());
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; focus: "title" | "notes" } | null>(null);
  const closeMenu = () => setMenu(null);
  const openMenu = (el: HTMLElement, kind: "meeting" | "folder", id: string) => {
    anchor.current = el;
    setMenu(menu?.id === id ? null : { kind, id });
  };

  const toggleFolder = (id: string) => {
    const next = new Set(closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setClosed(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
    } catch {
      /* без хранилища — только на сеанс */
    }
  };

  const { folders, loose } = groupMeetings(meetings, collections);
  const shownFolders = searching ? folders.filter((f) => f.meetings.length > 0) : folders;
  if (meetings.length === 0 && shownFolders.length === 0) {
    return <p className="list-empty">{searching ? "Ничего не найдено" : "Пока нет записей"}</p>;
  }
  const editing = edit ? meetings.find((m) => m.id === edit.id) : undefined;

  const dropProps = (folderId: string) => ({
    onDragOver: (e: DragEvent) => {
      if (picking || !e.dataTransfer.types.includes("text/x-memiro-meeting")) return;
      e.preventDefault();
      setDropOn(folderId);
    },
    onDragLeave: () => setDropOn((d) => (d === folderId ? null : d)),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData("text/x-memiro-meeting");
      setDropOn(null);
      if (id) void onMove?.(id, folderId);
    },
  });

  const renderMeeting = (m: Meeting, inFolder = false) => {
    const tr = progress?.[m.id];
    const gist = meetingGist(m);
    const n = picking ? (pickNumber?.(m.id) ?? 0) : 0;
    const cls = picking ? (n ? "m-item picked" : "m-item") : m.id === activeId ? "m-item active" : "m-item";
    return (
      <div key={m.id} className={menu?.id === m.id ? "m-row menu-open" : "m-row"}>
        <button
          type="button"
          className={cls}
          onClick={() => (picking ? onPick?.(m.id) : onSelect(m.id))}
          title={picking ? "Выбрать для объединения" : m.notes?.trim() ? m.notes : undefined}
          aria-pressed={picking ? n > 0 : undefined}
          aria-current={!picking && m.id === activeId ? "true" : undefined}
          draggable={!picking && !!onMove}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-memiro-meeting", m.id);
            e.dataTransfer.effectAllowed = "move";
          }}
        >
          {picking && <span className={n ? "m-pick on" : "m-pick"} aria-hidden="true">{n || ""}</span>}
          <span className="m-text">
            <span className="m-top">
              <span className="m-title">{m.title || "Без названия"}</span>
              <time className="m-when" dateTime={m.created_at}>{whenLabel(m.created_at, inFolder)}</time>
            </span>
            {tr?.running ? (
              <span className="m-sub m-run">
                <span className="mini-bar" aria-hidden="true"><i style={{ width: `${tr.percent}%` }} /></span>
                Расшифровка {Math.round(tr.percent)}%
              </span>
            ) : (
              <span className="m-sub">
                <span>{humanDuration(m.duration_secs)}</span>
                {gist && <span className="m-gist">{gist}</span>}
                {!gist && m.status === "recorded" && <span className="m-gist">не расшифрована</span>}
              </span>
            )}
          </span>
        </button>
        {!picking && (
          <button
            type="button"
            className="icon-btn m-more"
            aria-label="Действия со встречей"
            aria-haspopup="menu"
            aria-expanded={menu?.id === m.id}
            title="Переименовать, заметки, папка, удалить"
            onClick={(e) => openMenu(e.currentTarget, "meeting", m.id)}
          >
            <Ellipsis aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  const menuMeeting = menu?.kind === "meeting" ? meetings.find((m) => m.id === menu.id) : undefined;
  const menuFolder = menu?.kind === "folder" ? collections.find((c) => c.id === menu.id) : undefined;

  return (
    <>
      {shownFolders.map(({ collection: c, meetings: inside }) => {
        const open = searching || !closed.has(c.id);
        return (
          <div key={c.id} className={dropOn === c.id ? "folder drop" : "folder"} {...dropProps(c.id)}>
            <div className={menu?.id === c.id ? "m-row folder-head menu-open" : "m-row folder-head"}>
              {renaming?.id === c.id ? (
                <input
                  className="folder-input"
                  autoFocus
                  value={renaming.name}
                  aria-label="Имя папки"
                  onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(null);
                    if (e.key === "Enter" && renaming.name.trim()) {
                      void onRenameFolder?.(c.id, renaming.name.trim());
                      setRenaming(null);
                    }
                  }}
                  onBlur={() => {
                    if (renaming.name.trim() && renaming.name.trim() !== c.name) void onRenameFolder?.(c.id, renaming.name.trim());
                    setRenaming(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="folder-toggle"
                  aria-expanded={open}
                  onClick={() => toggleFolder(c.id)}
                  title={open ? "Свернуть папку" : "Развернуть папку"}
                >
                  <ChevronRight className={open ? "folder-caret open" : "folder-caret"} aria-hidden="true" />
                  <Folder className="folder-icon" aria-hidden="true" />
                  <span className="folder-name">{c.name}</span>
                  <span className="folder-count">{inside.length}</span>
                </button>
              )}
              {!picking && renaming?.id !== c.id && (
                <button
                  type="button"
                  className="icon-btn m-more"
                  aria-label="Действия с папкой"
                  aria-haspopup="menu"
                  aria-expanded={menu?.id === c.id}
                  title="Переименовать или удалить папку"
                  onClick={(e) => openMenu(e.currentTarget, "folder", c.id)}
                >
                  <Ellipsis aria-hidden="true" />
                </button>
              )}
            </div>
            {open && (
              <div className="folder-body">
                {inside.length === 0 ? (
                  <p className="folder-empty">Перетащите сюда встречу или выберите «В папку» в её меню.</p>
                ) : (
                  inside.map((m) => renderMeeting(m, true))
                )}
              </div>
            )}
          </div>
        );
      })}

      <div className={dropOn === "" ? "loose drop" : "loose"} {...dropProps("")}>
        {groupByDate(loose).map((g) => (
          <section key={g.label}>
            <h2 className="list-date">{g.label}</h2>
            {g.meetings.map((m) => renderMeeting(m))}
          </section>
        ))}
      </div>

      {menuMeeting && (
        <Menu anchor={anchor.current} label="Действия со встречей" onClose={closeMenu}>
          {menu?.move ? (
            <FolderItems
              meeting={menuMeeting}
              collections={collections}
              onBack={() => setMenu({ kind: "meeting", id: menuMeeting.id })}
              onPick={(folder) => {
                closeMenu();
                if ((menuMeeting.collection ?? "") !== folder) void onMove?.(menuMeeting.id, folder);
              }}
            />
          ) : (
            <>
              <MenuItem
                icon={PencilLine}
                onSelect={() => {
                  closeMenu();
                  setEdit({ id: menuMeeting.id, focus: "title" });
                }}
              >
                Переименовать
              </MenuItem>
              <MenuItem
                icon={NotebookPen}
                onSelect={() => {
                  closeMenu();
                  setEdit({ id: menuMeeting.id, focus: "notes" });
                }}
              >
                Заметки и участники
              </MenuItem>
              {onMove && (
                <MenuItem icon={Folder} submenu onSelect={() => setMenu({ kind: "meeting", id: menuMeeting.id, move: true })}>
                  В папку
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                icon={Trash2}
                danger
                onSelect={() => {
                  closeMenu();
                  setConfirmId(menuMeeting.id);
                }}
              >
                Удалить встречу…
              </MenuItem>
            </>
          )}
        </Menu>
      )}

      {menuFolder && (
        <Menu anchor={anchor.current} label="Действия с папкой" onClose={closeMenu}>
          <MenuItem
            icon={PencilLine}
            onSelect={() => {
              closeMenu();
              setRenaming({ id: menuFolder.id, name: menuFolder.name });
            }}
          >
            Переименовать папку
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={Trash2}
            danger
            onSelect={() => {
              closeMenu();
              setConfirmFolder(menuFolder);
            }}
          >
            Удалить папку…
          </MenuItem>
        </Menu>
      )}

      {/* Окна — порталом в body: список прокручивается внутри боковой панели. */}
      {editing && edit && createPortal(
        <MeetingEditDialog
          meeting={editing}
          focus={edit.focus}
          onCancel={() => setEdit(null)}
          onSave={async (patch) => {
            await onEdit?.(editing.id, patch);
            setEdit(null);
          }}
        />,
        document.body,
      )}

      {confirmId && createPortal(
        <ConfirmDialog
          message="Удалить эту встречу? Запись и расшифровка будут стёрты безвозвратно."
          onConfirm={() => {
            onDelete(confirmId);
            setConfirmId(null);
          }}
          onCancel={() => setConfirmId(null)}
        />,
        document.body,
      )}

      {confirmFolder && createPortal(
        <ConfirmDialog
          message={`Удалить папку «${confirmFolder.name}»? Встречи из неё останутся в списке.`}
          onConfirm={() => {
            void onDeleteFolder?.(confirmFolder.id);
            setConfirmFolder(null);
          }}
          onCancel={() => setConfirmFolder(null)}
        />,
        document.body,
      )}
    </>
  );
}
