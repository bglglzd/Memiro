import { Sheet } from "./ui";

interface Props {
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/// Тематический диалог подтверждения (вместо системного window.confirm,
/// который требовал отдельного ACL-разрешения и не всегда работал).
export function ConfirmDialog({
  message,
  confirmLabel = "Удалить",
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Sheet label="Подтверждение" className="confirm-modal" onClose={onCancel}>
      <p className="confirm-text">{message}</p>
      <div className="sheet-foot">
        <button type="button" className="btn" onClick={onCancel}>
          Отмена
        </button>
        <button type="button" className="btn danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  );
}
