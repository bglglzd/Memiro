import { describe, expect, it } from "vitest";
import { waveBars, wavePaths } from "../waveform";
import { speakerTones } from "../speakers";
import type { Transcript } from "../types";

const seg = (speaker: string, start_secs: number, end_secs: number) => ({ speaker, start_secs, end_secs, text: "…" });
const track = (peaks: number[], secs = 8) => ({ peaks, secs });
const talk: Transcript = { segments: [seg("spk3", 0, 2), seg("me", 2, 4), seg("spk1", 4, 8)] };

describe("speakerTones", () => {
  it("«Я» всегда синий, остальные — по порядку появления", () => {
    expect(speakerTones(talk)).toEqual({ me: 0, spk3: 1, spk1: 2 });
  });
  it("шестой собеседник не получает цвет «Я»", () => {
    const t = { segments: [0, 1, 2, 3, 4, 5].map((i) => seg(`spk${i}`, i, i + 1)) };
    expect(Object.entries(speakerTones(t)).filter(([, tone]) => tone === 0)).toEqual([["me", 0]]);
  });
});

describe("waveBars", () => {
  it("две дорожки: верх — вы, низ — цвет того собеседника, кто говорит", () => {
    const bars = waveBars({ top: track([0, 900, 0, 0]), bottom: track([900, 0, 900, 900]) }, talk, 8, 4);
    expect(bars.map((b) => b.upTone)).toEqual([0, 0, 0, 0]);
    // Пока говорите вы, низ держит цвет последнего собеседника.
    expect(bars.map((b) => b.downTone)).toEqual([1, 1, 2, 2]);
    expect(bars[1].up).toBe(1);
    expect(bars[1].down).toBe(0);
  });
  it("одна дорожка — волна симметричная, цвет говорящего", () => {
    const bars = waveBars({ top: track([500, 500, 500, 500]) }, talk, 8, 4);
    expect(bars.map((b) => [b.upTone, b.downTone])).toEqual([[1, 1], [0, 0], [2, 2], [2, 2]]);
    expect(bars.every((b) => b.up === b.down)).toBe(true);
  });
  it("нет расшифровки: вы — синий, собеседник — первый цвет; пустая запись — без столбиков", () => {
    expect(waveBars({ top: track([1, 2], 2), bottom: track([3, 4], 2) }, null, 2, 2)[0]).toMatchObject({ upTone: 0, downTone: 1 });
    expect(waveBars({ top: track([], 0) }, null, 0, 100)).toEqual([]);
  });
  it("один громкий щелчок не прижимает остальную речь", () => {
    const peaks = Array(100).fill(200);
    peaks[50] = 1000;
    expect(waveBars({ top: track(peaks, 100) }, null, 100, 100)[0].up).toBe(1);
  });
  it("дорожка короче записи стоит на своём времени, а не растягивается", () => {
    // Собеседник: 2 с из 4, звук на второй секунде.
    const bars = waveBars({ top: track([0, 0, 0, 500], 4), bottom: track([0, 700], 2) }, null, 4, 4);
    expect(bars.map((b) => b.down)).toEqual([0, 1, 0, 0]);
    expect(bars.map((b) => b.up)).toEqual([0, 0, 0, 1]);
    expect(wavePaths(bars).some((p) => p.d.includes("NaN"))).toBe(false);
  });
  it("короткая запись: столбиков больше, чем замеров, — без дыр", () => {
    const bars = waveBars({ top: track([500, 500], 1) }, null, 1, 7);
    expect(bars).toHaveLength(7);
    expect(bars.every((b) => b.up === 1)).toBe(true);
  });
});
