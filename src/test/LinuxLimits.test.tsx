import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { HotkeyStatus } from "../types";

const h = vi.hoisted(() => ({
  status: { mode: "window", portal: "ready", trigger: null } as HotkeyStatus,
  emit: undefined as undefined | ((s: HotkeyStatus) => void),
}));
const api = vi.hoisted(() => ({
  hotkeyStatus: vi.fn(async () => h.status),
  hotkeyPressed: vi.fn(async () => {}),
  hotkeyEverywhere: vi.fn(async (_on: boolean) => h.status),
  updateHotkey: vi.fn(async () => {}),
}));
vi.mock("../api", () => ({ api }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.0.0" }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, cb: (e: { payload: HotkeyStatus }) => void) => {
    h.emit = (payload) => cb({ payload });
    return () => {};
  }),
}));
vi.mock("../updater", () => ({ findUpdate: async () => null }));
vi.mock("../platform", async (orig) => ({ ...(await orig<typeof import("../platform")>()), platform: "linux", isMac: false }));

import { SettingsPage } from "../components/SettingsPage";
import { matchesAccel, useWindowHotkey } from "../hotkey";
import { getSettings, saveSettings } from "../settings";

const set = (s: Partial<HotkeyStatus>) => (h.status = { mode: "window", portal: "ready", trigger: null, ...s });
const press = (init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { code: "KeyR", ctrlKey: true, shiftKey: true, ...init });
const everywhere = () => screen.findByRole("switch", { name: "Работать из других окон" });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  set({});
});
afterEach(cleanup);

describe("Linux: настройки говорят, откуда сработает клавиша", () => {
  const open = () => render(<SettingsPage tab="rec" onClose={vi.fn()} />);

  it("X11: из любого окна, лишнего переключателя нет; авто-запись скрыта", async () => {
    set({ mode: "global", portal: "unknown" });
    open();
    await waitFor(() => expect(api.hotkeyStatus).toHaveBeenCalled());
    expect(screen.getByText(/Сочетание работает из любого окна/)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Работать из других окон" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Записывать звонки сами" })).not.toBeInTheDocument();
  });

  it("Wayland с порталом: работает в окне Memiro, для остальных нужно разрешение", async () => {
    open();
    expect(await screen.findByText(/когда открыто окно Memiro.*нужно разрешение системы/)).toBeInTheDocument();
    expect(await everywhere()).not.toBeChecked();
  });

  it.each([
    ["blocked", /запущен в песочнице.*значок в трее/],
    ["unavailable", /рабочий стол не даёт.*значок в трее/],
  ] as const)("портал %s: названа причина, переключателя нет", async (portal, text) => {
    set({ portal });
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Работать из других окон" })).not.toBeInTheDocument();
  });

  it("согласие получено: показано сочетание системы, выбор запомнен", async () => {
    open();
    fireEvent.click(await everywhere());
    expect(api.hotkeyEverywhere).toHaveBeenCalledWith(true);
    act(() => h.emit?.({ mode: "portal", portal: "ready", trigger: "Super+F9" }));
    expect(screen.getByText("F9")).toBeInTheDocument();
    expect(screen.getByText(/из любого окна.*в настройках системы/)).toBeInTheDocument();
    expect(await everywhere()).toBeChecked();
    expect(getSettings().hotkeyEverywhere).toBe(true);
  });

  it("отказ в окне системы: при следующем запуске не спрашиваем", async () => {
    open();
    api.hotkeyEverywhere.mockResolvedValueOnce({ mode: "window", portal: "denied", trigger: null });
    fireEvent.click(await everywhere());
    await waitFor(() => expect(getSettings().hotkeyEverywhere).toBe(false));
  });
});

describe("Wayland: клавишу ловит окно Memiro", () => {
  const Probe = () => {
    useWindowHotkey();
    return null;
  };
  const start = async () => {
    render(<Probe />);
    await waitFor(() => expect(api.hotkeyStatus).toHaveBeenCalled());
    await act(async () => {});
  };

  it("одно нажатие — один вызов, удержание не повторяет, чужие сочетания мимо", async () => {
    await start();
    press();
    press({ repeat: true });
    press({ altKey: true });
    press({ code: "KeyT" });
    expect(api.hotkeyPressed).toHaveBeenCalledTimes(1);
  });

  it("берёт сочетание из настроек; выключенное не срабатывает", async () => {
    await start();
    saveSettings({ ...getSettings(), hotkey: "Alt+F9" });
    press();
    expect(api.hotkeyPressed).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { code: "F9", altKey: true });
    expect(api.hotkeyPressed).toHaveBeenCalledTimes(1);
    saveSettings({ ...getSettings(), hotkey: "" });
    press();
    expect(api.hotkeyPressed).toHaveBeenCalledTimes(1);
  });

  it("клавишу держит система — окно молчит", async () => {
    set({ mode: "portal", trigger: "Ctrl+Shift+R" });
    await start();
    press();
    expect(api.hotkeyPressed).not.toHaveBeenCalled();
  });

  it("выбор нового сочетания в настройках запись не запускает", async () => {
    render(
      <>
        <Probe />
        <SettingsPage tab="rec" onClose={vi.fn()} />
      </>,
    );
    await everywhere();
    fireEvent.click(screen.getByRole("button", { name: "Изменить" }));
    press();
    expect(api.hotkeyPressed).not.toHaveBeenCalled();
  });

  it("сравнение по физической клавише", () => {
    const e = { code: "Comma", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false };
    expect(matchesAccel(e, "Ctrl+,")).toBe(true);
    expect(matchesAccel(e, "")).toBe(false);
  });
});
