/// Волна в плеере: громкость дорожек по времени, окрашенная голосами.

import type { Transcript } from "./types";
import { speakerTones } from "./speakers";

/// Сколько корзин громкости запрашивать у бэкенда (на экране — меньше).
export const WAVE_BUCKETS = 480;

/// Громкость дорожки (0…1000) и её собственная длина: дорожки встречи могут
/// кончаться в разное время.
export interface WaveTrack {
  peaks: number[];
  secs: number;
}

export interface WaveSource {
  /// Верх волны: ваш микрофон или единственная дорожка.
  top: WaveTrack;
  /// Низ: собеседник. Нет — волна симметричная, по одной дорожке.
  bottom?: WaveTrack;
}

export interface WaveBar {
  up: number;
  down: number;
  /// Номера цветов (`--spk-N`) верхней и нижней половины.
  upTone: number;
  downTone: number;
}

/// Громкость дорожки в `n` столбцах общей шкалы `duration`: самое громкое место
/// столбца; после конца дорожки — тишина.
function onTimeline({ peaks, secs }: WaveTrack, duration: number, n: number): number[] {
  const perSec = secs > 0 ? peaks.length / secs : 0;
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((i / n) * duration * perSec);
    const to = Math.max(from + 1, Math.floor(((i + 1) / n) * duration * perSec));
    let max = 0;
    for (let j = from; j < to && j < peaks.length; j++) max = Math.max(max, peaks[j]);
    return max;
  });
}

/// Громкость → высота 0…1: относительно самых громких мест (а не одного
/// щелчка), с корнем — тихая речь остаётся видимой.
function heights(values: number[]): number[] {
  if (values.length === 0) return [];
  // Тишину не считаем: в дорожке с редкой речью она занимает почти всё.
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return values.map(() => 0);
  const loud = Math.max(40, sorted[Math.floor((sorted.length - 1) * 0.97)]);
  return values.map((v) => Math.sqrt(Math.min(1, Math.max(0, v) / loud)));
}

/// Чей голос звучит в момент `t` среди реплик, прошедших фильтр; в паузе —
/// последний говоривший (до первой реплики — первый).
function toneTimeline(transcript: Transcript | null, keep: (speaker: string) => boolean, fallback: number) {
  const tones = speakerTones(transcript);
  const segs = (transcript?.segments ?? []).filter((s) => keep(s.speaker));
  let i = 0;
  return (t: number): number => {
    while (i + 1 < segs.length && segs[i + 1].start_secs <= t) i++;
    return segs.length ? tones[segs[i].speaker] : fallback;
  };
}

/// Столбики волны для ширины в `count` штук.
export function waveBars(src: WaveSource, transcript: Transcript | null, duration: number, count: number): WaveBar[] {
  const two = !!src.bottom;
  const total = duration > 0 ? duration : Math.max(src.top.secs, src.bottom?.secs ?? 0);
  if (count <= 0 || total <= 0 || (src.top.peaks.length === 0 && !src.bottom?.peaks.length)) return [];
  const n = count;
  const top = heights(onTimeline(src.top, total, n));
  const bottom = src.bottom ? heights(onTimeline(src.bottom, total, n)) : top;
  const at = (i: number) => ((i + 0.5) / n) * total;
  const single = toneTimeline(transcript, () => true, 0);
  const peer = toneTimeline(transcript, (s) => s !== "me", 1);
  return top.map((up, i) => {
    const t = two ? 0 : single(at(i));
    return { up, down: bottom[i], upTone: t, downTone: two ? peer(at(i)) : t };
  });
}

/// Контуры столбиков по цветам: один `path` на цвет вместо сотен узлов.
/// Поле рисунка — `bars.length` × 100, ось — посередине.
export function wavePaths(bars: WaveBar[]): { tone: number; d: string }[] {
  const byTone = new Map<number, string[]>();
  const add = (tone: number, i: number, y: number, h: number) => {
    const list = byTone.get(tone) ?? [];
    list.push(`M${i + 0.2} ${y.toFixed(1)}h0.6v${h.toFixed(1)}h-0.6z`);
    byTone.set(tone, list);
  };
  const MIN = 2;
  bars.forEach((b, i) => {
    const up = Math.max(MIN, b.up * 48);
    const down = Math.max(MIN, b.down * 48);
    add(b.upTone, i, 50 - up, up);
    add(b.downTone, i, 50, down);
  });
  return [...byTone.entries()].sort((a, b) => a[0] - b[0]).map(([tone, parts]) => ({ tone, d: parts.join("") }));
}
