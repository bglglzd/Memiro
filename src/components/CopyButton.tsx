import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyToClipboard } from "../clipboard";

/// Кнопка-значок «скопировать» с галочкой-подтверждением. `text` — строка или
/// функция, дающая строку в момент клика (удобно для отложенной очистки Markdown).
export function CopyButton({
  text,
  title,
  disabled = false,
}: {
  text: string | (() => string);
  title: string;
  disabled?: boolean;
}) {
  const [done, setDone] = useState(false);

  const copy = async () => {
    const value = typeof text === "function" ? text() : text;
    await copyToClipboard(value);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };

  return (
    <button
      type="button"
      className={done ? "icon-btn done" : "icon-btn"}
      onClick={() => void copy()}
      title={done ? "Скопировано" : title}
      aria-label={done ? "Скопировано" : title}
      disabled={disabled}
    >
      {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
}
