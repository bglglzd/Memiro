/// Длительность словами: «45 с», «31 мин», «1 ч 04 мин».
export function humanDuration(secs: number): string {
  const safe = Math.max(0, Math.round(secs));
  if (safe < 60) return `${safe} с`;
  const min = Math.round(safe / 60);
  if (min < 60) return `${min} мин`;
  return `${Math.floor(min / 60)} ч ${(min % 60).toString().padStart(2, "0")} мин`;
}
