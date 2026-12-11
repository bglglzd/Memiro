import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Merge, Play } from "lucide-react";
import type { Transcript } from "../types";
import type { SpeakerLabels } from "../labels";
import { defaultName, nameForSpeaker } from "../labels";
import { speakerStats, speakerTones } from "../speakers";
import { clock } from "../export";
import { Segmented } from "./ui";

interface Props {
  transcript: Transcript;
  labels: SpeakerLabels;
  /// Записанная встреча: «Я» — микрофон, остальные — собеседники.
  recorded: boolean;
  /// Текущий выбор числа голосов: "auto" | "1".."8".
  count: string;
  /// Есть сохранённый анализ голосов — число можно менять мгновенно.
  canRecluster: boolean;
  busy: boolean;
  onRename: (id: string, name: string) => void;
  onCount: (value: string) => void;
  onMerge: (from: string, into: string) => void;
  onPlaySample: (start: number, end: number) => void;
}

const COUNTS = ["auto", "1", "2", "3", "4", "5", "6"];

/// Вкладка «Голоса»: кто говорил и сколько, имена, образец голоса, объединить
/// ошибочно разделённые голоса и поменять их число — без повторной расшифровки.
export function SpeakersPanel({
  transcript,
  labels,
  recorded,
  count,
  canRecluster,
  busy,
  onRename,
  onCount,
  onMerge,
  onPlaySample,
}: Props) {
  const stats = useMemo(() => speakerStats(transcript), [transcript]);
  const tones = useMemo(() => speakerTones(transcript), [transcript]);
  const [mergeFrom, setMergeFrom] = useState<string | null>(null);
  const who = recorded ? "Собеседников" : "Голосов в записи";
  // Число больше шести выбирают перед расшифровкой — показываем и его.
  const counts = COUNTS.includes(count) ? COUNTS : [...COUNTS, count];

  return (
    <section className="group voices">
      <div className="grp">
        <div className="cell voices-count">
          <span className="cell-title">{who}</span>
          <div className="cell-end">
            <Segmented
              label={who}
              value={count}
              onChange={onCount}
              disabled={busy}
              options={counts.map((v) => ({
                value: v,
                label: v === "auto" ? "Авто" : v,
                title:
                  v === "auto"
                    ? "Определить число голосов автоматически"
                    : canRecluster
                      ? `Разделить ровно на ${v}: мгновенно, текст не меняется`
                      : "Применится при следующей расшифровке",
              }))}
            />
          </div>
        </div>
        {stats.map((s) => {
          const name = nameForSpeaker(labels, s.id);
          const targets = stats.filter((o) => o.id !== s.id && o.id !== "me");
          const pct = Math.round(s.share * 100);
          return (
            <div
              className="cell voice"
              key={s.id}
              style={{ ["--c" as string]: `var(--spk-${tones[s.id] ?? 0})` } as CSSProperties}
            >
              <button
                type="button"
                className="icon-btn voice-play"
                onClick={() => onPlaySample(s.sample.start, s.sample.end)}
                title={`Послушать образец: «${s.sample.text.slice(0, 80)}»`}
                aria-label={`Образец голоса: ${name}`}
              >
                <Play className="solid" aria-hidden="true" />
              </button>
              <div className="voice-main">
                <input
                  className="voice-name"
                  value={labels[s.id] ?? ""}
                  placeholder={defaultName(s.id)}
                  onChange={(e) => onRename(s.id, e.target.value)}
                  aria-label={`Имя: ${name}`}
                />
                <span className="voice-bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(2, pct)}%` }} />
                </span>
              </div>
              <span className="cell-value num">
                {pct}%<span className="dot">·</span>{clock(s.secs)}
              </span>
              {s.id !== "me" && targets.length > 0 ? (
                mergeFrom === s.id ? (
                  <select
                    className="select voice-merge"
                    autoFocus
                    defaultValue=""
                    disabled={busy}
                    aria-label={`Голос ${name} — тот же человек, что…`}
                    onBlur={() => setMergeFrom(null)}
                    onChange={(e) => {
                      if (e.target.value) onMerge(s.id, e.target.value);
                      setMergeFrom(null);
                    }}
                  >
                    <option value="" disabled>
                      Это тот же человек, что…
                    </option>
                    {targets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {nameForSpeaker(labels, o.id)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    onClick={() => setMergeFrom(s.id)}
                    title="Один человек разделился на два голоса? Объединить"
                    aria-label={`Объединить голос ${name} с другим`}
                  >
                    <Merge aria-hidden="true" />
                  </button>
                )
              ) : (
                <span className="icon-gap" />
              )}
            </div>
          );
        })}
      </div>
      <p className="foot">
        Послушайте образец и впишите имя: оно попадёт в стенограмму, экспорт и отчёты.
        {recorded ? " «Я» — ваш микрофон." : ""} При смене числа голосов текст не меняется.
      </p>
    </section>
  );
}
