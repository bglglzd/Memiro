import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const fx = vi.hoisted(() => ({
  installed: false,
  finish: (() => {}) as () => void,
  fail: ((_: string) => {}) as (e: string) => void,
  emit: ((_: unknown) => {}) as (e: unknown) => void,
}));
vi.mock("../api", () => ({
  api: {
    modelsStatus: async () => [{ id: "small", bytes: 488e6, installed: fx.installed }],
    downloadModel: () => new Promise<void>((res, rej) => { fx.finish = res; fx.fail = rej; }),
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_: string, f: (e: unknown) => void) => { fx.emit = f; return () => {}; },
}));

import { ModelsManager } from "../components/ModelsManager";

afterEach(cleanup);
const show = () => render(<ModelsManager selected="parakeet-tdt-0.6b-v3" onSelect={vi.fn()} />);

it("загрузка переживает закрытие раздела настроек и там же заканчивается", async () => {
  show();
  await userEvent.click(await screen.findByRole("button", { name: /Скачать/ }));
  await act(async () => fx.emit({ payload: { id: "small", percent: 40 } }));
  expect(screen.getByText("40%")).toBeInTheDocument();
  cleanup();
  show();
  expect(screen.getByText("40%")).toBeInTheDocument();
  fx.installed = true;
  await act(async () => fx.finish());
  expect(await screen.findByRole("button", { name: "Удалить" })).toBeInTheDocument();
  expect(screen.queryByText("40%")).toBeNull();
});

it("ошибка загрузки видна, модель можно скачать снова", async () => {
  fx.installed = false;
  show();
  await userEvent.click(await screen.findByRole("button", { name: /Скачать/ }));
  await act(async () => fx.fail("нет сети"));
  expect(await screen.findByText("нет сети")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Скачать/ })).toBeEnabled();
});
