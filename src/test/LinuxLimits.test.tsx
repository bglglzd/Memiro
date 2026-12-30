import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const api = vi.hoisted(() => ({
  systemInfo: vi.fn(async () => ({ os: "linux", os_version: "", arch: "x86_64", wayland: true })),
}));
vi.mock("../api", () => ({ api }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.0.0" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("../updater", () => ({ findUpdate: async () => null }));
vi.mock("../platform", async (orig) => ({ ...(await orig<typeof import("../platform")>()), platform: "linux", isMac: false }));

import { SettingsPage } from "../components/SettingsPage";

afterEach(cleanup);

describe("Linux: интерфейс не обещает того, что не работает", () => {
  it("нет переключателя авто-записи, а про сочетание в Wayland сказано прямо", async () => {
    render(<SettingsPage tab="rec" onClose={vi.fn()} />);
    expect(await screen.findByText(/из других окон не срабатывает/)).toBeInTheDocument();
    expect(screen.queryByText(/Сочетание работает из любого окна/)).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Записывать звонки сами" })).not.toBeInTheDocument();
  });
});
