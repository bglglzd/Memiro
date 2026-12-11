import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue("/data/recording.wav"),
  convertFileSrc: () => "asset://localhost/data/recording.wav",
}));
vi.mock("../platform", () => ({ platform: "linux", isMac: false, defaultHotkey: () => "Ctrl+Shift+R" }));
import { api } from "../api";
afterEach(() => vi.unstubAllGlobals());
describe("WebKitGTK playback", () => {
  it("loads asset bytes into a WAV object URL for the media pipeline", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["RIFF"]) });
    const createObjectURL = vi.fn().mockReturnValue("blob:playable");
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("URL", { createObjectURL });
    expect(await api.trackUrl("test", "mic.wav", 2)).toBe("blob:playable");
    expect(fetcher).toHaveBeenCalledWith("asset://localhost/data/recording.wav?v=2");
    expect(createObjectURL.mock.calls[0][0].type).toBe("audio/wav");
  });
  it("reports a failed asset read instead of returning an unusable player URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    await expect(api.trackUrl("test", "mic.wav")).rejects.toThrow("404");
  });
});
describe("merged conversation audio", () => {
  it("plays the merged track through the same WebKitGTK-safe path", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["RIFF"]) }));
    vi.stubGlobal("URL", { createObjectURL: vi.fn().mockReturnValue("blob:merged") });
    expect(await api.mergedUrl("test")).toBe("blob:merged");
  });
});
