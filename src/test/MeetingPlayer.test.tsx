import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { MeetingView } from "../components/MeetingView";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => `asset://${path}` }));
// Asset URLs as on Windows/macOS (Linux loads blobs through fetch).
vi.mock("../platform", async (orig) => ({ ...(await orig<typeof import("../platform")>()), platform: "windows" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn(async () => null) }));
vi.mock("../log", () => ({ logInfo: vi.fn(), logError: vi.fn() }));
vi.mock("../components/AiPanel", () => ({ AiPanel: () => null }));
vi.mock("../components/AudioEditor", () => ({ AudioEditor: () => null }));
vi.mock("../components/ExportModal", () => ({ ExportModal: () => null }));
vi.mock("../components/SpeakersPanel", () => ({ SpeakersPanel: () => null }));
vi.mock("../components/CopyLogButton", () => ({ CopyLogButton: () => null }));

const call = vi.mocked(invoke);
const meeting = { id: "player", created_at: "2026-01-01T00:00:00Z", title: "Synthetic meeting", participants: "", topic: "", duration_secs: 4, folder: "player", status: "transcribed", source: "recorded", notes: "", collection: "" };

let played: string[] = [];
let pending: { src: string; resolve: () => void; reject: (e: unknown) => void }[] = [];

beforeEach(() => {
  localStorage.clear();
  call.mockReset();
  played = [];
  pending = [];
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.getAttribute("src") ?? "");
    return new Promise<void>((resolve, reject) => pending.push({ src: this.getAttribute("src") ?? "", resolve, reject }));
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Synthetic IPC: merged audio is unavailable, so the player falls back to
// the two recorded tracks. No native audio is involved.
function fallbackIpc(opts: { tracksFail?: boolean } = {}) {
  call.mockImplementation(async (command, args: any) => {
    if (command === "get_transcript") return { segments: [] };
    if (command === "get_reports") return {};
    if (command === "refine_pending") return { running: false, pending: 0 };
    if (command === "has_voice_analysis" || command === "ai_correction_available") return false;
    if (command === "merged_audio") throw "merged audio missing";
    if (command === "track_path") {
      if (opts.tracksFail) throw "track missing";
      return args.trackFile;
    }
  });
}

const audios = () => Array.from(document.querySelectorAll("audio"));

it("starts a queued ▶ only when both fallback tracks are ready", async () => {
  fallbackIpc();
  render(<MeetingView meeting={meeting} onTranscribe={vi.fn()} onMetaSaved={vi.fn()} />);
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  const [mic, sys] = audios();
  expect(mic.getAttribute("src")).toBe("asset://mic.wav");
  expect(sys.getAttribute("src")).toBe("asset://system.wav");

  await userEvent.click(screen.getByRole("button", { name: "Играть" }));
  expect(screen.getByText("Загружаю запись…")).toBeTruthy();
  fireEvent.loadedMetadata(mic);
  expect(played).toEqual([]);
  fireEvent.loadedMetadata(sys);
  expect(played).toEqual(["asset://mic.wav", "asset://system.wav"]);
});

it("an aborted play() after Pause does not restart playback", async () => {
  fallbackIpc();
  render(<MeetingView meeting={meeting} onTranscribe={vi.fn()} onMetaSaved={vi.fn()} />);
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  const [mic, sys] = audios();
  fireEvent.loadedMetadata(mic);
  fireEvent.loadedMetadata(sys);

  await userEvent.click(screen.getByRole("button", { name: "Играть" }));
  expect(played.length).toBe(2);
  await userEvent.click(screen.getByRole("button", { name: "Пауза" }));
  await act(async () => {
    pending.forEach((p) => p.reject(new DOMException("aborted", "AbortError")));
    await new Promise((r) => setTimeout(r, 0));
  });
  fireEvent.loadedMetadata(mic);
  expect(played.length).toBe(2);
  expect(screen.getByRole("button", { name: "Играть" })).toBeTruthy();
});

it("▶ does not hang on «Загружаю запись…» when the recording failed to load", async () => {
  fallbackIpc({ tracksFail: true });
  render(<MeetingView meeting={meeting} onTranscribe={vi.fn()} onMetaSaved={vi.fn()} />);
  await screen.findByText(/Не удалось загрузить запись/);
  await userEvent.click(screen.getByRole("button", { name: "Играть" }));
  expect(screen.queryByText("Загружаю запись…")).toBeNull();
  expect(screen.getByRole("button", { name: "Играть" })).toBeTruthy();
});
