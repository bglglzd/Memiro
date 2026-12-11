import { describe, expect, it } from "vitest";
import { pickNewRecordings, speakerPref } from "../autotranscribe";
import type { Meeting } from "../types";

const m = (id: string, at: string, extra: Partial<Meeting> = {}): Meeting => ({
  id, created_at: at, title: "", participants: "", topic: "", duration_secs: 60, folder: "", status: "recorded", source: "recorded", ...extra,
});
const since = Date.parse("2026-12-11T10:00:00Z");

describe("pickNewRecordings", () => {
  it("picks only fresh, untranscribed, not yet started recordings in order", () => {
    const list = [
      m("late", "2026-12-11T10:30:00Z"),
      m("old", "2026-12-10T10:00:00Z"),
      m("done", "2026-12-11T10:10:00Z", { status: "transcribed" }),
      m("import", "2026-12-11T10:10:00Z", { source: "imported" }),
      m("blip", "2026-12-11T10:10:00Z", { duration_secs: 2 }),
      m("started", "2026-12-11T10:10:00Z"),
      m("early", "2026-12-11T10:05:00Z"),
    ];
    expect(pickNewRecordings(list, since, new Set(["started"])).map((x) => x.id)).toEqual(["early", "late"]);
  });
});

describe("speakerPref", () => {
  it("reads the per-meeting voice count, auto otherwise", () => {
    localStorage.setItem("3uxo.speakers.a", "3");
    localStorage.setItem("3uxo.speakers.b", "auto");
    expect(speakerPref("a")).toBe(3);
    expect(speakerPref("b")).toBeNull();
    expect(speakerPref("c")).toBeNull();
  });
});
