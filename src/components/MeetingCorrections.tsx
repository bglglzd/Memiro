import { useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api";
import { getFixes, MEETING_TEXT_EVENT } from "../fixes";
import type { Fix } from "../fixes";

/// Сквозные замены во встрече: термин исправляется сразу во всех её текстах.
export function MeetingCorrections({
  id,
  disabled,
  onClose,
  onBusy,
}: {
  id: string;
  disabled: boolean;
  onClose?: () => void;
  /// Идёт сохранение: лист нельзя закрыть, иначе ошибку никто не увидит.
  onBusy?: (busy: boolean) => void;
}) {
  const [fixes, setRules] = useState(() => getFixes(id));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusyState] = useState(false);
  const setBusy = (v: boolean) => {
    setBusyState(v);
    onBusy?.(v);
  };
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const running = useRef(false);
  const apply = async (changes: Fix[]) => {
    if (disabled || running.current || !changes.length) return;
    running.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const count = await api.applyMeetingFixes(id, changes);
      setFrom(""); setTo("");
      setMessage(`Сохранено текстов: ${count}. Правила применяются и к новым расшифровкам и отчётам этой встречи.`);
    } catch (e) {
      setError(`Не удалось применить все исправления: ${String(e)}. Часть текстов могла сохраниться — проверьте их перед повтором.`);
    } finally {
      setRules(getFixes(id));
      window.dispatchEvent(new CustomEvent(MEETING_TEXT_EVENT, { detail: { id } }));
      running.current = false;
      setBusy(false);
    }
  };
  const add = () => {
    const fix = { from: from.trim(), to };
    if (!fix.from) return;
    void apply([fix]);
  };
  const remove = async (from: string) => {
    if (disabled || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await api.removeMeetingFix(id, from);
      setRules(getFixes(id)); setError("");
    } catch (e) { setError(String(e)); }
    finally { running.current = false; setBusy(false); }
  };
  return (
    <div className="fixes">
      <h2>Заменить слово везде</h2>
      <p className="lead">
        В расшифровке и во всех отчётах этой встречи: целые слова, без учёта регистра. Правило действует и на
        новые расшифровки. Если убрать правило, уже сделанные замены останутся.
      </p>
      {fixes.length > 0 && (
        <div className="grp fix-rules">
          {fixes.map((fix, index) => (
            <div className="cell" key={`${fix.from}-${index}`}>
              <span className="cell-title">
                {fix.from} → {fix.to || "(удалить)"}
              </span>
              <button
                type="button"
                className="icon-btn"
                disabled={disabled || busy}
                onClick={() => void remove(fix.from)}
                aria-label={`Убрать правило ${fix.from}`}
                title="Убрать правило"
              >
                <X aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="field-row">
        <div className="field">
          <label htmlFor={`fix-from-${id}`}>Как написано</label>
          <input id={`fix-from-${id}`} value={from} onChange={(e) => setFrom(e.target.value)} disabled={disabled || busy} />
        </div>
        <div className="field">
          <label htmlFor={`fix-to-${id}`}>Как правильно</label>
          <input id={`fix-to-${id}`} value={to} onChange={(e) => setTo(e.target.value)} disabled={disabled || busy} />
        </div>
      </div>
      {message && <p className="ok" role="status">{message}</p>}
      {error && <p className="bad" role="alert">{error}</p>}
      <div className="sheet-foot">
        {fixes.length > 0 && (
          <button type="button" className="btn" disabled={disabled || busy} onClick={() => void apply(fixes)}>
            Применить правила заново
          </button>
        )}
        <span className="spacer" />
        {onClose && (
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Закрыть
          </button>
        )}
        <button type="button" className="btn primary" disabled={disabled || busy || !from.trim()} onClick={add}>
          {busy ? "Применяю…" : "Исправить везде"}
        </button>
      </div>
    </div>
  );
}
