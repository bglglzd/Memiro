/// Разделы настроек и переход к ним из любого места приложения.
export type SettingsTab = "rec" | "asr" | "ai" | "app";

export const SETTINGS_OPEN_EVENT = "memiro-open-settings";

/// Открыть настройки на нужном разделе (например, «ИИ» из панели итогов).
export function openSettings(tab: SettingsTab): void {
  window.dispatchEvent(new CustomEvent<SettingsTab>(SETTINGS_OPEN_EVENT, { detail: tab }));
}
