import { describe, expect, it } from "vitest";
import { waveBars, wavePaths } from "../waveform";
import { speakerTones } from "../speakers";
import type { Transcript } from "../types";

const seg = (speaker: string, start_secs: number, end_secs: number) => ({ speaker, start_secs, end_secs, text: "…" });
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
    const bars = waveBars({ top: [0, 900, 0, 0], bottom: [900, 0, 900, 900] }, talk, 8, 4);
    expect(bars.map((b) => b.upTone)).toEqual([0, 0, 0, 0]);
    // Пока говорите вы, низ держит цвет последнего собеседника.
    expect(bars.map((b) => b.downTone)).toEqual([1, 1, 2, 2]);
    expect(bars[1].up).toBe(1);
    expect(bars[1].down).toBe(0);
  });
  it("одна дорожка — волна симметричная, цвет говорящего", () => {
    const bars = waveBars({ top: [500, 500, 500, 500] }, talk, 8, 4);
    expect(bars.map((b) => [b.upTone, b.downTone])).toEqual([[1, 1], [0, 0], [2, 2], [2, 2]]);
    expect(bars.every((b) => b.up === b.down)).toBe(true);
  });
  it("нет расшифровки: вы — синий, собеседник — первый цвет; пустая запись — без столбиков", () => {
    expect(waveBars({ top: [1, 2], bottom: [3, 4] }, null, 2, 2)[0]).toMatchObject({ upTone: 0, downTone: 1 });
    expect(waveBars({ top: [] }, null, 0, 100)).toEqual([]);
  });
  it("один громкий щелчок не прижимает остальную речь", () => {
    const top = Array(100).fill(200);
    top[50] = 1000;
    expect(waveBars({ top }, null, 100, 100)[0].up).toBe(1);
  });
  it("собеседник: массив короче — без NaN в контурах", () => {
    const paths = wavePaths(waveBars({ top: [10, 20, 30, 40], bottom: [5, 5] }, null, 4, 4));
    expect(paths.map((p) => p.tone)).toEqual([0, 1]);
    expect(paths.some((p) => p.d.includes("NaN"))).toBe(false);
  });
});
