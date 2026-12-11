import { describe, it, expect } from "vitest";
import { humanDuration } from "../util";

describe("humanDuration", () => {
  it("секунды, минуты, часы", () => {
    expect([0, 45, 60, 65, 3599, 3840, 7200].map(humanDuration)).toEqual([
      "0 с",
      "45 с",
      "1 мин",
      "1 мин",
      "1 ч 00 мин",
      "1 ч 04 мин",
      "2 ч 00 мин",
    ]);
  });
});
