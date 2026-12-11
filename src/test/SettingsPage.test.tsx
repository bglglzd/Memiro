import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const api = vi.hoisted(() => ({
  updateHotkey: vi.fn(async () => {}),
  setNotifications: vi.fn(async () => {}),
  testNotification: vi.fn(async () => {}),
  setAutorecord: vi.fn(async () => {}),
  modelsStatus: vi.fn(async () => []),
}));
vi.mock("../api", () => ({ api }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.0.0" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("../updater", () => ({ findUpdate: async () => null }));
vi.mock("../platform", async (orig) => ({ ...(await orig<typeof import("../platform")>()), platform: "windows", isMac: false }));

import { SettingsPage } from "../components/SettingsPage";
import { getSettings, saveSettings } from "../settings";
import { getThemePref } from "../theme";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("SettingsPage", () => {
  it("сохраняет сразу и применяет только то, что изменилось", async () => {
    render(<SettingsPage tab="rec" onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole("switch", { name: "Записывать звонки сами" }));
    expect(getSettings().autoRecord.enabled).toBe(true);
    expect(api.setAutorecord).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("checkbox", { name: "Zoom" }));
    expect(getSettings().autoRecord.apps).toEqual(["zoom"]);
    expect(api.setAutorecord).toHaveBeenLastCalledWith(true, ["Zoom.exe", "CptHost.exe"], true, 5, 12);
    expect(api.updateHotkey).not.toHaveBeenCalled();
    expect(api.setNotifications).not.toHaveBeenCalled();
  });

  it("не затирает то, что изменилось снаружи, пока страница открыта", async () => {
    render(<SettingsPage tab="asr" onClose={vi.fn()} />);
    // Memiro выучил слово из правки в соседнем окне.
    const s = getSettings();
    saveSettings({ ...s, whisper: { ...s.whisper, learned: "жира => Jira" } });
    await userEvent.type(screen.getByLabelText("Словарь: термины, имена, команды"), "Figma");
    expect(getSettings().whisper.vocabulary).toBe("Figma");
    expect(getSettings().whisper.learned).toBe("жира => Jira");
  });

  it("сервер распознавания недоступен, пока ИИ не подключён", () => {
    render(<SettingsPage tab="asr" onClose={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "На сервере ИИ" })).toBeDisabled();
  });

  it("оформление: своя тема и снова «как в системе»", async () => {
    render(<SettingsPage tab="app" onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole("radio", { name: "Тёмное" }));
    expect(getThemePref()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    await userEvent.click(screen.getByRole("radio", { name: "Как в системе" }));
    expect(getThemePref()).toBe("system");
  });

  it("Esc возвращает к встречам, но сначала отпускает поле", async () => {
    const onClose = vi.fn();
    render(<SettingsPage tab="ai" onClose={onClose} />);
    await userEvent.click(screen.getByLabelText("Адрес"));
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
