import { useState } from "react";
import { Sheet } from "./ui";
import type { UpdateInfo } from "../updater";
import { installUpdate } from "../updater";
import { Markdown } from "./Markdown";

interface Props {
  info: UpdateInfo;
  /// Идёт запись — перезапуск её оборвёт, поэтому обновление ждёт.
  recording: boolean;
  onLater: () => void;
}

/// «Доступна новая версия»: что нового + «Обновить и перезапустить». После
/// согласия всё автоматически: скачивание, установка, перезапуск.
export function UpdateDialog({ info, recording, onLater }: Props) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const installing = progress !== null;

  const install = async () => {
    setError("");
    setProgress(0);
    try {
      await installUpdate(info, setProgress);
    } catch (e) {
      setProgress(null);
      setError(`Не получилось обновиться: ${String(e)}`);
    }
  };

  return (
    <Sheet label="Доступно обновление" className="update-modal" onClose={installing ? undefined : onLater}>
        <h2>Доступно обновление</h2>
        <p className="lead">
          Memiro AI {info.version}, у вас {info.currentVersion}
        </p>
        {info.notes.trim() && (
          <div className="update-notes prose">
            <Markdown>{info.notes}</Markdown>
          </div>
        )}
        {recording && !installing && (
          <p className="hint">
            Сейчас идёт запись — обновление перезапустит приложение. Остановите
            запись, затем обновитесь.
          </p>
        )}
        {installing && (
          <div className="update-progress">
            <div className="progress">
              <div
                className="progress-bar"
                style={{ width: `${progress! < 0 ? 100 : progress}%` }}
              />
            </div>
            <span className="hint">
              {progress! >= 100
                ? "Устанавливаю и перезапускаю…"
                : progress! < 0
                  ? "Скачиваю…"
                  : `Скачиваю… ${Math.round(progress!)}%`}
            </span>
          </div>
        )}
        {error && <div className="banner" role="alert">{error}</div>}
        <div className="sheet-foot">
          <span className="hint">Записи и настройки сохранятся.</span>
          <span className="spacer" />
            <button className="btn" onClick={onLater} disabled={installing}>
              Позже
            </button>
            <button
              className="btn primary"
              onClick={install}
              disabled={installing || recording}
            >
              Обновить и перезапустить
            </button>
        </div>
    </Sheet>
  );
}
