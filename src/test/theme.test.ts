import { beforeEach, expect, it, vi } from "vitest";

const setTheme = vi.hoisted(() => vi.fn(async (_: string | null) => {}));
const os = vi.hoisted(() => ({ platform: "linux" }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTheme }) }));
vi.mock("../platform", () => os);

/// Система тёмная; окно на Linux, как tao, навязывает webview свою тему.
let dark = true;
beforeEach(() => {
  vi.resetModules();
  setTheme.mockReset();
  localStorage.clear();
  dark = true;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  window.matchMedia = ((q: string) => ({ matches: q.includes("light") ? !dark : dark, addEventListener: () => {} })) as never;
});
const settle = () => new Promise((r) => setTimeout(r, 20));
const shown = () => document.documentElement.dataset.theme;

it("Linux, «как в системе»: окно не трогаем — null включил бы светлую тему", async () => {
  os.platform = "linux";
  (await import("../theme")).initTheme();
  await settle();
  expect(shown()).toBe("dark");
  expect(setTheme).not.toHaveBeenCalled();
});

it("Linux: после своей темы «как в системе» возвращает системную", async () => {
  os.platform = "linux";
  const t = await import("../theme");
  t.initTheme();
  setTheme.mockImplementation(async (v) => void (dark = v === "dark"));
  t.setThemePref("light");
  await settle();
  expect(shown()).toBe("light");
  t.setThemePref("system");
  await settle();
  expect(shown()).toBe("dark");
  expect(setTheme).toHaveBeenLastCalledWith("dark");
});

it("Windows и macOS: окно следует за системой", async () => {
  os.platform = "macos";
  (await import("../theme")).initTheme();
  await settle();
  expect(setTheme).toHaveBeenLastCalledWith(null);
});
