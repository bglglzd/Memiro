import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { MeetingView } from "../components/MeetingView";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn(async () => "/tmp/out.wav") }));
vi.mock("../log", () => ({ logInfo: vi.fn(), logError: vi.fn() }));

const call = vi.mocked(invoke);
const base = { id: "menu", created_at: "2026-01-01T00:00:00Z", title: "Синтетическая", participants: "", topic: "", duration_secs: 4, folder: "menu", status: "transcribed", source: "recorded", notes: "", collection: "" };
const folders = [{ id: "f1", name: "Работа", created_at: "2026-01-01T00:00:00Z" }];

beforeEach(() => {
  localStorage.clear();
  call.mockReset();
  call.mockImplementation(async (command) => {
    if (command === "get_transcript") return { segments: [{ speaker: "me", start_secs: 0, end_secs: 1, text: "Привет" }] };
    if (command === "get_reports") return {};
    if (command === "refine_pending") return { running: false, pending: 0 };
    if (command === "has_voice_analysis" || command === "ai_correction_available") return false;
  });
});
afterEach(cleanup);

const open = () => userEvent.click(screen.getByRole("button", { name: "Действия с этой встречей" }));
const item = (name: string | RegExp) => userEvent.click(screen.getByRole("menuitem", { name }));

async function show(extra: Partial<typeof base> = {}) {
  const on = { onMove: vi.fn(), onDelete: vi.fn(), onTranscribe: vi.fn() };
  render(<MeetingView meeting={{ ...base, ...extra }} onMetaSaved={vi.fn()} collections={folders} {...on} />);
  await screen.findByText("Привет");
  return on;
}

it("скачивает весь разговор и отдельные дорожки", async () => {
  await show();
  await open();
  await item("Скачать весь разговор");
  expect(call).toHaveBeenCalledWith("export_audio", expect.objectContaining({ id: "menu" }));
  await open();
  await item("Скачать одну дорожку");
  await item("Собеседник");
  expect(vi.mocked(save)).toHaveBeenLastCalledWith(expect.objectContaining({ defaultPath: "Синтетическая — Собеседник.wav" }));
});

it("перекладывает в папку и убирает из неё", async () => {
  const on = await show({ collection: "f1" });
  await open();
  await item("В папку");
  expect(screen.getByRole("menuitemradio", { name: "Работа" })).toHaveAttribute("aria-checked", "true");
  await item("Убрать из папки");
  expect(on.onMove).toHaveBeenCalledWith("");
});

it("удаляет только после подтверждения", async () => {
  const on = await show();
  await open();
  await item("Удалить встречу…");
  expect(on.onDelete).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Удалить" }));
  expect(on.onDelete).toHaveBeenCalledTimes(1);
});

it("язык встречи выбирается в меню, расшифровка заново его использует", async () => {
  const on = await show();
  await open();
  await item(/^Язык разговора/);
  await userEvent.click(screen.getByRole("menuitemradio", { name: "English" }));
  expect(localStorage.getItem("3uxo.lang.menu")).toBe("en");
  await open();
  await item("Расшифровать заново");
  expect(on.onTranscribe).toHaveBeenCalledWith(null, false, false);
});

it("у импортированной записи одна дорожка, у заметки нет вкладки «Голоса»", async () => {
  localStorage.setItem("3uxo.solo.menu", "1");
  await show();
  expect(screen.queryByRole("tab", { name: "Голоса" })).toBeNull();
  cleanup();
  await show({ source: "imported" });
  expect(screen.getByRole("tab", { name: "Голоса" })).toBeInTheDocument();
  await open();
  expect(screen.getByRole("menuitem", { name: "Скачать запись" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Скачать весь разговор" })).toBeNull();
});

it("меню: Esc закрывает и возвращает фокус, стрелки ходят по пунктам", async () => {
  await show();
  await open();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("menuitem", { name: "Название и участники…" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.getByRole("button", { name: "Действия с этой встречей" })).toHaveFocus();
});

it("подменю не теряет фокус: Esc закрывает меню", async () => {
  await show();
  await open();
  await item("В папку");
  await waitFor(() => expect(screen.getByRole("menu")).toContainElement(document.activeElement as HTMLElement));
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
});

const withData = (segments: unknown[], reports: unknown) =>
  call.mockImplementation(async (command) => {
    if (command === "get_transcript") return { segments };
    if (command === "get_reports") return reports;
    if (command === "refine_pending") return { running: false, pending: 0 };
    if (command === "has_voice_analysis" || command === "ai_correction_available") return false;
  });

it("пустая расшифровка при готовых итогах: расшифровать снова можно из «Стенограммы»", async () => {
  withData([], { summary: "Договорились" });
  const onTranscribe = vi.fn();
  render(<MeetingView meeting={base} onMetaSaved={vi.fn()} onTranscribe={onTranscribe} />);
  await userEvent.click(await screen.findByRole("tab", { name: "Стенограмма" }));
  expect(screen.getByText("В расшифровке нет ни одной реплики")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Расшифровать" }));
  expect(onTranscribe).toHaveBeenCalledTimes(1);
});

it("ошибка фонового ИИ видна на вкладке «Стенограмма» и уходит при новой попытке", async () => {
  await show();
  const send = (detail: object) => act(() => void window.dispatchEvent(new CustomEvent("memiro-ai-auto", { detail })));
  send({ id: "other", busy: false, error: "чужая" });
  expect(screen.queryByText("чужая")).toBeNull();
  send({ id: "menu", busy: false, error: "ИИ-правка расшифровки: сервер не отвечает" });
  expect(screen.getAllByText(/сервер не отвечает/)).toHaveLength(1);
  send({ id: "menu", busy: true });
  expect(screen.queryByText(/сервер не отвечает/)).toBeNull();
});

it("лист замен не закрывается, пока замены сохраняются: ошибка остаётся на виду", async () => {
  await show();
  let fail = (_: string) => {};
  const prev = call.getMockImplementation()!;
  call.mockImplementation((command, ...rest) =>
    command === "save_transcript" ? new Promise((_, reject) => { fail = reject; }) : prev(command, ...rest),
  );
  await open();
  await item("Заменить слово везде…");
  await userEvent.type(screen.getByLabelText("Как написано"), "Привет");
  await userEvent.type(screen.getByLabelText("Как правильно"), "Здравствуйте");
  await userEvent.click(screen.getByRole("button", { name: "Исправить везде" }));
  await userEvent.keyboard("{Escape}");
  expect(screen.getByRole("dialog", { name: "Заменить слово везде" })).toBeInTheDocument();
  await waitFor(() => expect(call).toHaveBeenCalledWith("save_transcript", expect.anything()));
  await act(async () => fail("диск полон"));
  expect(await screen.findByText(/диск полон/)).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});
