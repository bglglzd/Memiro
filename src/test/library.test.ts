import { describe, expect, it } from "vitest";
import { dateGroupLabel, groupByDate, groupMeetings, meetingGist, mergeOrder, toggleSelected, whenLabel } from "../library";
import type { Meeting } from "../types";

const m = (id: string, at: string, collection = ""): Meeting => ({
  id,
  created_at: at,
  title: id,
  participants: "",
  topic: "",
  duration_secs: 60,
  folder: id,
  status: "recorded",
  collection,
});

describe("library", () => {
  const meetings = [m("c", "2026-10-03"), m("b", "2026-10-02", "f1"), m("a", "2026-10-01", "gone")];
  const cols = [
    { id: "f2", name: "Юристы", created_at: "" },
    { id: "f1", name: "Клиент", created_at: "" },
  ];

  it("groups meetings by folders, folders by name", () => {
    const g = groupMeetings(meetings, cols);
    expect(g.folders.map((f) => f.collection.name)).toEqual(["Клиент", "Юристы"]);
    expect(g.folders[0].meetings.map((x) => x.id)).toEqual(["b"]);
    expect(g.folders[1].meetings).toEqual([]);
    // Папки больше нет — встреча вне папок.
    expect(g.loose.map((x) => x.id)).toEqual(["c", "a"]);
  });

  it("merges in click order or by time", () => {
    let sel: string[] = [];
    sel = toggleSelected(sel, "c");
    sel = toggleSelected(sel, "a");
    sel = toggleSelected(sel, "b");
    expect(sel).toEqual(["c", "a", "b"]);
    expect(mergeOrder(sel, meetings, false)).toEqual(["c", "a", "b"]);
    expect(mergeOrder(sel, meetings, true)).toEqual(["a", "b", "c"]);
    expect(toggleSelected(sel, "a")).toEqual(["c", "b"]);
  });
});

describe("даты в списке", () => {
  const now = new Date(2026, 11, 12, 1, 0);
  const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();

  it("группы: сегодня, вчера, неделя, месяц, месяц с годом", () => {
    expect(dateGroupLabel(iso(2026, 11, 12, 0), now)).toBe("Сегодня");
    expect(dateGroupLabel(iso(2026, 11, 11, 23), now)).toBe("Вчера");
    expect(dateGroupLabel(iso(2026, 11, 5), now)).toBe("Последние 7 дней");
    expect(dateGroupLabel(iso(2026, 11, 4), now)).toBe("Декабрь");
    expect(dateGroupLabel(iso(2026, 10, 2), now)).toBe("Ноябрь");
    expect(dateGroupLabel(iso(2025, 10, 2), now)).toBe("Ноябрь 2025");
    expect(dateGroupLabel("мусор", now)).toBe("Без даты");
  });
  it("порядок встреч и групп — как в списке", () => {
    const list = [m("a", iso(2026, 11, 12, 0)), m("b", iso(2026, 11, 11)), m("c", iso(2026, 11, 11, 9))];
    expect(groupByDate(list, now).map((g) => [g.label, g.meetings.map((x) => x.id)])).toEqual([
      ["Сегодня", ["a"]],
      ["Вчера", ["b", "c"]],
    ]);
  });
  it("время у свежих встреч, дата у остальных; в папке время — только у сегодняшних", () => {
    expect(whenLabel(iso(2026, 11, 11, 14), false, now)).toBe("14:00");
    expect(whenLabel(iso(2026, 11, 11, 14), true, now)).toMatch(/^11 дек/);
    expect(whenLabel(iso(2025, 4, 3), false, now)).toMatch(/25/);
  });
  it("подпись в списке: заметка, иначе тема, иначе участники", () => {
    const base = { ...m("a", iso(2026, 11, 12)), participants: "Юлия", topic: "Релиз", notes: "\n  важное\nдальше" };
    expect(meetingGist(base)).toBe("важное");
    expect(meetingGist({ ...base, notes: "" })).toBe("Релиз");
    expect(meetingGist({ ...base, notes: "", topic: "" })).toBe("Юлия");
  });
});
