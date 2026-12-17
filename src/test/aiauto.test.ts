import { describe, it, expect, vi, beforeEach } from "vitest";

const { api, trail, logError } = vi.hoisted(() => ({
  api: {
    suggestMeta: vi.fn(),
    updateMeetingMeta: vi.fn(),
    getReports: vi.fn(),
    getMeeting: vi.fn(),
    generateReport: vi.fn(),
  },
  trail: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("../api", () => ({ api }));
vi.mock("../log", () => ({ logTrail: trail, logError }));

import { runAutoAi } from "../aiauto";
import { getSettings, saveSettings } from "../settings";
import { AI_AUTO_EVENT, autoAiError, autoAiState, clearAutoAiError, setAutoAiState } from "../reports";
import type { Meeting } from "../types";

const meeting: Meeting = {
  id: "m1",
  created_at: "2026-12-18T01:16:27Z",
  title: "Новая встреча",
  participants: "",
  topic: "",
  duration_secs: 190,
  folder: "m1",
  status: "transcribed",
};

const withAi = () => ({
  ...getSettings(),
  ai: { base_url: "https://ai.example/v1", api_key: "k", model: "m" },
});

const lines = () => trail.mock.calls.map((c) => c[0] as string);

describe("runAutoAi trail", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("logs why it did nothing when AI is not configured", async () => {
    saveSettings({ ...getSettings(), ai: { base_url: "", api_key: "", model: "" } });
    expect(await runAutoAi(meeting)).toBe(false);
    expect(lines()).toEqual(["auto ai m1: skipped, AI not configured"]);
  });

  it("logs each step of title and summary, without meeting text", async () => {
    saveSettings(withAi());
    api.suggestMeta.mockResolvedValue({ title: "Секретный проект", participants: "", topic: "" });
    api.updateMeetingMeta.mockResolvedValue(undefined);
    api.getReports.mockResolvedValue({});
    api.generateReport.mockResolvedValue("итог");
    expect(await runAutoAi(meeting)).toBe(true);
    expect(lines()).toEqual([
      "auto ai m1: start (title=true, summary=true)",
      "auto ai m1: title set",
      "auto ai m1: summary done",
    ]);
    expect(lines().join(" ")).not.toContain("Секретный");
    expect(autoAiState("m1")).toBeNull();
  });

  it("keeps the busy state readable while the AI works", async () => {
    saveSettings(withAi());
    let finish: (v: unknown) => void = () => {};
    api.suggestMeta.mockReturnValue(new Promise((r) => (finish = r)));
    api.getReports.mockResolvedValue({ summary: "есть" });
    const run = runAutoAi(meeting);
    expect(autoAiState("m1")?.label).toBe("Придумываю заголовок…");
    finish({ title: "", participants: "", topic: "" });
    await run;
    expect(autoAiState("m1")).toBeNull();
    expect(lines()).toContain("auto ai m1: no title in AI answer");
    expect(lines()).toContain("auto ai m1: summary already exists");
  });

  it("logs the failing step as an error", async () => {
    saveSettings(withAi());
    api.suggestMeta.mockRejectedValue("http error: сервер ИИ не ответил за 10 мин");
    expect(await runAutoAi(meeting)).toBe(false);
    expect(logError).toHaveBeenCalledWith("auto ai m1", "http error: сервер ИИ не ответил за 10 мин");
    // Встреча была закрыта — ошибку покажут, когда её откроют (и при повторном
    // монтировании экрана), пока ИИ по встрече не запустят снова.
    expect(autoAiError("m1")).toContain("сервер ИИ не ответил за 10 мин");
    expect(autoAiError("m1")).toContain("сервер ИИ не ответил за 10 мин");
    api.suggestMeta.mockResolvedValue({ title: "", participants: "", topic: "" });
    api.getReports.mockResolvedValue({ summary: "есть" });
    await runAutoAi(meeting);
    expect(autoAiError("m1")).toBe("");
  });

  it("keeps parallel AI operations apart", () => {
    setAutoAiState({ id: "m2", op: "correct", busy: true, label: "Исправляю" });
    setAutoAiState({ id: "m2", op: "ai", busy: true, label: "Итоги" });
    setAutoAiState({ id: "m2", op: "correct", busy: false, error: "правка упала" });
    // Итоги ещё идут, ошибка правки не потерялась.
    expect(autoAiState("m2")?.label).toBe("Итоги");
    setAutoAiState({ id: "m2", op: "ai", busy: false });
    expect(autoAiState("m2")).toBeNull();
    expect(autoAiError("m2")).toBe("правка упала");
  });

  it("a successful manual AI request clears the automatic error and tells the screen", () => {
    setAutoAiState({ id: "m3", op: "ai", busy: false, error: "итоги упали" });
    setAutoAiState({ id: "m3", op: "correct", busy: false, error: "правка упала" });
    const seen: unknown[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener(AI_AUTO_EVENT, on);
    clearAutoAiError("m3");
    clearAutoAiError("m3");
    window.removeEventListener(AI_AUTO_EVENT, on);
    expect(autoAiError("m3")).toBe("правка упала");
    expect(seen).toEqual([{ id: "m3", op: "ai", busy: false }]);
  });

  it("queues a second run for the same meeting behind the pending one", async () => {
    saveSettings(withAi());
    let answer = (_: unknown) => {};
    api.suggestMeta.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    api.updateMeetingMeta.mockResolvedValue(undefined);
    api.getReports.mockResolvedValue({ summary: "есть" });
    const m4 = { ...meeting, id: "m4" };
    api.getMeeting.mockResolvedValue({ ...m4, title: "Планёрка" });
    const first = runAutoAi(m4);
    const second = runAutoAi(m4);
    expect(lines()).toContain("auto ai m4: queued after the pending run");
    await Promise.resolve();
    expect(api.suggestMeta).toHaveBeenCalledTimes(1);
    answer({ title: "Планёрка", participants: "", topic: "" });
    expect(await first).toBe(true);
    // Заголовок уже поставлен, итоги есть — повтор ничего не запрашивает.
    expect(await second).toBe(false);
    expect(api.suggestMeta).toHaveBeenCalledTimes(1);
    expect(api.getMeeting).toHaveBeenCalledWith("m4");
    expect(autoAiState("m4")).toBeNull();
  });
});
