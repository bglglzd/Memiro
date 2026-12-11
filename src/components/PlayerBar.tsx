import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { MessageSquarePlus, Pause, Play } from "lucide-react";
import type { Transcript } from "../types";
import { clock } from "../export";
import { waveBars, wavePaths } from "../waveform";
import type { WaveSource } from "../waveform";

const RATES = [1, 1.5, 2];
export const rateLabel = (r: number) => `${String(r).replace(".", ",")}×`;
export const isRate = (r: number) => RATES.includes(r);

interface Props {
  playing: boolean;
  /// Нажали «Играть», а запись ещё грузится.
  waiting: boolean;
  time: number;
  duration: number;
  /// Запись загружена — можно перематывать.
  ready: boolean;
  rate: number;
  /// Громкость дорожек; нет — вместо волны ровная линия.
  wave: WaveSource | null;
  transcript: Transcript | null;
  onToggle: () => void;
  onSeek: (t: number) => void;
  onRate: (r: number) => void;
  /// Дописать реплику с текущего момента (нет — кнопка скрыта).
  onAddTurn?: () => void;
}

/// Столбики волны; перерисовываются только при смене записи или ширины.
const Bars = memo(function Bars({ paths, count }: { paths: { tone: number; d: string }[]; count: number }) {
  return (
    <svg viewBox={`0 0 ${count} 100`} preserveAspectRatio="none" aria-hidden="true">
      {paths.map((p) => (
        <path key={p.tone} d={p.d} fill={`var(--spk-${p.tone})`} />
      ))}
    </svg>
  );
});

/// Плеер встречи: волна — вверх ваш голос, вниз собеседники, цвет — кто
/// говорит. Перемотка — обычный ползунок поверх волны (мышь и клавиатура).
export function PlayerBar(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 560));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const count = Math.max(40, Math.round(width / 4.5));
  const bars = useMemo(
    () => (p.wave ? waveBars(p.wave, p.transcript, p.duration, count) : []),
    [p.wave, p.transcript, p.duration, count],
  );
  const paths = useMemo(() => wavePaths(bars), [bars]);
  const pct = p.duration > 0 ? Math.min(100, (p.time / p.duration) * 100) : 0;
  const nextRate = RATES[(RATES.indexOf(p.rate) + 1) % RATES.length];

  return (
    <div className="player">
      <button type="button" className="play-btn" onClick={p.onToggle} aria-label={p.playing ? "Пауза" : "Играть"}>
        {p.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
      <div className="wv" ref={box}>
        <div className="wv-track">
          {paths.length > 0 ? (
            <>
              <div className="wv-bars">
                <Bars paths={paths} count={bars.length} />
              </div>
              <div className="wv-bars played" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` } as CSSProperties}>
                <Bars paths={paths} count={bars.length} />
              </div>
            </>
          ) : (
            <div className="wv-flat">
              <i style={{ width: `${pct}%` }} />
            </div>
          )}
          <span className="wv-head" style={{ left: `${pct}%` }} />
          <input
            type="range"
            className="wv-range"
            min={0}
            max={p.duration || 0}
            step={0.1}
            value={p.time}
            disabled={!p.ready}
            onChange={(e) => p.onSeek(parseFloat(e.target.value))}
            aria-label="Перемотка"
            aria-valuetext={`${clock(p.time)} из ${clock(p.duration)}`}
          />
        </div>
        <div className="wv-times">
          <span>{p.waiting ? "Загружаю запись…" : clock(p.time)}</span>
          <span>{clock(p.duration)}</span>
        </div>
      </div>
      {p.onAddTurn && (
        <button
          type="button"
          className="icon-btn"
          onClick={p.onAddTurn}
          title="Слышите фразу, которой нет в тексте? Пауза и новая реплика с этого момента"
          aria-label="Дописать реплику с этого момента"
        >
          <MessageSquarePlus aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="rate"
        onClick={() => p.onRate(nextRate)}
        title={`Скорость ${rateLabel(p.rate)}. Нажмите для ${rateLabel(nextRate)}`}
        aria-label={`Скорость ${rateLabel(p.rate)}`}
      >
        {rateLabel(p.rate)}
      </button>
    </div>
  );
}
