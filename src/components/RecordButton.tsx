import { Mic, Pause, Play, Square } from "lucide-react";
import { clock } from "../export";

interface Props {
  recording: boolean;
  paused?: boolean;
  elapsed?: number;
  /// Сочетание клавиш для подсказки («Ctrl+Shift+R»).
  hotkey?: string;
  onStart: () => void;
  /// Заметка для себя: один голос, расшифровывается только микрофон.
  onStartNote?: () => void;
  onStop: () => void;
  onPause?: () => void;
  onResume?: () => void;
}

/// Низ боковой панели: начать запись (встреча или заметка), а во время
/// записи — время, пауза и остановка; видно с любого экрана.
export function RecordButton({
  recording,
  paused = false,
  elapsed = 0,
  hotkey = "",
  onStart,
  onStartNote,
  onStop,
  onPause,
  onResume,
}: Props) {
  if (!recording) {
    return (
      <div className="rec-bar">
        <button
          type="button"
          className="rec-start"
          onClick={() => onStart()}
          title={hotkey ? `Записать встречу или звонок (${hotkey})` : "Записать встречу или звонок"}
        >
          <i aria-hidden="true" />
          Начать запись
        </button>
        {onStartNote && (
          <button
            type="button"
            className="rec-note"
            onClick={onStartNote}
            title="Заметка для себя: расшифруется только ваш микрофон"
            aria-label="Записать заметку для себя"
          >
            <Mic aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={paused ? "rec-bar live paused" : "rec-bar live"}>
      <i className="rec-dot" aria-hidden="true" />
      <span className="rec-state">{paused ? "На паузе" : "Идёт запись"}</span>
      <span className="rec-time">{clock(elapsed)}</span>
      <button
        type="button"
        className="icon-btn"
        onClick={paused ? onResume : onPause}
        title={paused ? "Продолжить запись" : "Поставить запись на паузу"}
        aria-label={paused ? "Продолжить" : "Пауза"}
      >
        {paused ? <Play className="solid" aria-hidden="true" /> : <Pause className="solid" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="icon-btn rec-stop"
        onClick={onStop}
        title="Завершить запись"
        aria-label={paused ? "На паузе — завершить запись" : "Завершить запись"}
      >
        <Square className="solid" aria-hidden="true" />
      </button>
    </div>
  );
}
