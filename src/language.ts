/// Язык встречи: весь разговор на одном языке — русском (по умолчанию) или
/// английском. Хранится по встрече (`3uxo.lang.<id>`).
export type MeetingLanguage = "ru" | "en";

export function getMeetingLanguage(id: string): MeetingLanguage {
  return localStorage.getItem(`3uxo.lang.${id}`) === "en" ? "en" : "ru";
}

export function setMeetingLanguage(id: string, lang: MeetingLanguage): void {
  if (lang === "en") localStorage.setItem(`3uxo.lang.${id}`, "en");
  else localStorage.removeItem(`3uxo.lang.${id}`);
}
