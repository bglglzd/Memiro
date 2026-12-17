import { describe, it, expect, beforeEach } from "vitest";
import { logInfo, logError, logTrail, getLogText, clearLog, setAppInfo, persistable } from "../log";

describe("log", () => {
  beforeEach(() => clearLog());

  it("records info and error entries with header", () => {
    setAppInfo("test-env");
    logInfo("hello");
    logError("ctx", new Error("boom"));
    const t = getLogText();
    expect(t).toContain("Memiro AI diagnostics");
    expect(t).toContain("test-env");
    expect(t).toContain("INFO hello");
    expect(t).toContain("ERROR ctx:");
    expect(t).toContain("boom");
  });

  it("trail lines go to the in-memory log as info", () => {
    logTrail("auto ai m1: start");
    expect(getLogText()).toContain("INFO auto ai m1: start");
  });

  it("clear empties the log", () => {
    logInfo("x");
    clearLog();
    expect(getLogText()).not.toContain("INFO x");
  });

  it("persistable drops AI server response bodies and personal data", () => {
    const msg = 'generate_report: HTTP 400: {"error":"bad input: Иван сказал про сделку"}\nmore';
    const out = persistable(msg);
    expect(out).toBe("generate_report: HTTP 400 (ответ сервера не сохраняется)");
    expect(persistable("open /home/brad/x key sk-abcdefghijkl")).toBe("open /home/~/x key sk-***");
  });
});
