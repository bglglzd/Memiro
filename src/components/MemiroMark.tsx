import { useId } from "react";

interface Props {
  /** Размер квадрата в px. */
  size?: number;
  className?: string;
}

/** Высоты столбиков вверх («Я») и вниз (собеседник) по позициям, доли от `h`. */
interface Wave {
  gap: number;
  w: number;
  h: number;
  up: number[];
  down: number[];
}

// Та же геометрия, что у иконки приложения (src-tauri/icons, public/memiro.svg):
// полная волна — для крупного знака, упрощённая с толстыми столбиками — для мелкого.
const FULL: Wave = { gap: 90, w: 50, h: 280, up: [0.36, 0.7, 1, 0.55, 0, 0, 0], down: [0, 0, 0, 0.45, 0.9, 0.62, 0.3] };
const SMALL: Wave = { gap: 132, w: 88, h: 300, up: [0.5, 1, 0.55, 0, 0], down: [0, 0, 0.5, 1, 0.5] };
const MID = 24;
const UP = "#4da3ff";
const DOWN = "#ffa64d";

function bars(g: Wave) {
  const x0 = 512 - ((g.up.length - 1) * g.gap + g.w) / 2;
  return g.up.flatMap((u, i) => {
    const x = x0 + i * g.gap;
    const d = g.down[i];
    const out = [];
    if (u)
      out.push(
        <rect key={`u${i}`} x={x} y={512 - MID / 2 - u * g.h} width={g.w} height={u * g.h} rx={g.w / 2} fill={UP} />,
      );
    if (d)
      out.push(<rect key={`d${i}`} x={x} y={512 + MID / 2} width={g.w} height={d * g.h} rx={g.w / 2} fill={DOWN} />);
    return out;
  });
}

/**
 * Знак Memiro — иконка приложения «Разговор»: тёмная плитка, волна — вы вверх синим,
 * собеседник вниз оранжевым, как в плеере. Совпадает с иконкой в системе.
 * id градиента уникален на инстанс (useId), чтобы несколько знаков не конфликтовали.
 */
export function MemiroMark({ size = 30, className }: Props) {
  const gid = useId();
  const small = size <= 40;
  // Поле плитки в квадрате 1024 — как у PNG-иконок: 40 (крупные) и 32 (мелкие).
  const m = small ? 32 : 40;
  const s = 1024 - 2 * m;
  const r = small ? 210 : 216;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${m} ${m} ${s} ${s}`}
      className={className ? `memiro-mark ${className}` : "memiro-mark"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#2c2c2e" />
          <stop offset="1" stopColor="#151517" />
        </linearGradient>
      </defs>
      <rect x={m} y={m} width={s} height={s} rx={r} fill={`url(#${gid})`} />
      <rect
        x={m + 1}
        y={m + 1}
        width={s - 2}
        height={s - 2}
        rx={r - 1}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.1}
        strokeWidth={2}
      />
      {small ? bars(SMALL) : <g transform={`translate(512 512) scale(${944 / 824}) translate(-512 -512)`}>{bars(FULL)}</g>}
    </svg>
  );
}
