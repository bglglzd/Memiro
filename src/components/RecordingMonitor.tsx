import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Square, Volume2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TrackLevels } from "../types";
import { clock } from "../export";
import { getSettings, isAiConfigured } from "../settings";

interface Props {
  levels: TrackLevels;
  solo: boolean;
  paused?: boolean;
  elapsed?: number;
  onStop?: () => void;
  onPause?: () => void;
  onResume?: () => void;
}

const HISTORY = 100; // ~6 с при опросе 60 мс
const POLL_MS = 60;
const SILENCE_THRESH = 0.04; // перцептивная (0..1)
const SILENCE_WARN_SECS = 3;

// Перцептивная шкала: речь выглядит живо, тишина — плоско.
const scale = (v: number) => Math.sqrt(Math.max(0, Math.min(1000, v)) / 1000);

interface LaneProps {
  title: string;
  icon: LucideIcon;
  levels: number[]; // история 0..1, длиной HISTORY
  silenceSecs: number;
  tone: 0 | 1;
}

function Lane({ title, icon: Icon, levels, silenceSecs, tone }: LaneProps) {
  const silent = silenceSecs >= SILENCE_WARN_SECS;
  return (
    <div className="lane">
      <div className="lane-name">
        <Icon aria-hidden="true" />
        <span>
          <span>{title}</span>
          {silent && <small>тишина {Math.floor(silenceSecs)} с</small>}
        </span>
      </div>
      <svg viewBox={`0 0 ${HISTORY} 100`} preserveAspectRatio="none" fill={`var(--spk-${tone})`} aria-hidden="true">
        {levels.map((v, i) => {
          const h = Math.max(3, v * 100);
          return <rect key={i} x={i + 0.22} y={(100 - h) / 2} width={0.56} height={h} />;
        })}
      </svg>
    </div>
  );
}

/// Что произойдёт после остановки — по настройкам, без лишних обещаний.
function afterStop(): string {
  const s = getSettings();
  if (s.autoTranscribe === false || s.whisper.engine === "server") return "После остановки запись появится в списке встреч.";
  const ai = isAiConfigured(s);
  const extra = [ai && s.aiAuto.title ? "даст название" : "", ai && s.aiAuto.summary ? "соберёт итоги" : ""].filter(Boolean);
  return `После остановки Memiro сам расшифрует разговор${extra.length ? `, ${extra.join(" и ")}` : ""}.`;
}

export function RecordingMonitor({ levels, solo, paused = false, elapsed = 0, onStop, onPause, onResume }: Props) {
  const [micHist, setMicHist] = useState<number[]>(() =>
    Array(HISTORY).fill(0),
  );
  const [sysHist, setSysHist] = useState<number[]>(() =>
    Array(HISTORY).fill(0),
  );
  const micSilence = useRef(0);
  const sysSilence = useRef(0);

  useEffect(() => {
    const m = scale(levels.mic);
    const s = scale(levels.system);
    micSilence.current = m < SILENCE_THRESH ? micSilence.current + 1 : 0;
    sysSilence.current = s < SILENCE_THRESH ? sysSilence.current + 1 : 0;
    setMicHist((prev) => [...prev.slice(1), m]);
    setSysHist((prev) => [...prev.slice(1), s]);
  }, [levels]);

  const micSecs = (micSilence.current * POLL_MS) / 1000;
  const sysSecs = (sysSilence.current * POLL_MS) / 1000;

  return (
    <div className="recorder">
      <div className="recorder-in">
        <p className="rec-clock" role="timer">{clock(elapsed)}</p>
        <p className="rec-line">{paused ? "Запись на паузе" : solo ? "Записывается заметка" : "Запись идёт"}</p>
        <div className={paused ? "lanes paused" : "lanes"}>
          <Lane title="Вы" icon={Mic} levels={micHist} silenceSecs={micSecs} tone={0} />
          {!solo && <Lane title="Собеседник" icon={Volume2} levels={sysHist} silenceSecs={sysSecs} tone={1} />}
        </div>
        <div className="rec-actions">
          <button type="button" className="big" onClick={paused ? onResume : onPause}>
            {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            {paused ? "Продолжить" : "Пауза"}
          </button>
          <button type="button" className="big red" onClick={onStop}>
            <Square aria-hidden="true" />
            Остановить
          </button>
        </div>
        <p className="foot">{afterStop()}</p>
      </div>
    </div>
  );
}
