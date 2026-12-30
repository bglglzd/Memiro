import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { AudioLines, ChevronLeft, Mic, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DEFAULT_MODEL, getSettings, isAiConfigured, saveSettings, SETTINGS_EVENT } from "../settings";
import type { AiCheck, AppSettings, HotkeyStatus } from "../types";
import type { SettingsTab } from "../navigation";
import { api } from "../api";
import { AUTO_RECORD_APPS, customProcs, resolveProcesses } from "../autorecord";
import { getThemePref, setThemePref } from "../theme";
import type { ThemePref } from "../theme";
import { findUpdate } from "../updater";
import { accelKeys, isMac, platform } from "../platform";
import { openBugReport } from "../bugreport";
import { CopyLogButton } from "./CopyLogButton";
import { HotkeyCapture } from "./HotkeyCapture";
import { useHotkeyStatus } from "../hotkey";
import { ModelsManager } from "./ModelsManager";
import { MacPermissions } from "./MacPermissions";
import { MemiroMark } from "./MemiroMark";
import { Cell, Group, Segmented, Switch } from "./ui";

const TABS: { id: SettingsTab; title: string; icon: LucideIcon }[] = [
  { id: "rec", title: "Запись", icon: Mic },
  { id: "asr", title: "Распознавание", icon: AudioLines },
  { id: "ai", title: "ИИ", icon: Sparkles },
  { id: "app", title: "Приложение", icon: SlidersHorizontal },
];

/// Боковая панель в настройках: назад к встречам и разделы.
export function SettingsNav({
  tab,
  onTab,
  onBack,
}: {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onBack: () => void;
}) {
  return (
    <nav className="set-nav" aria-label="Разделы настроек">
      <button type="button" className="back" onClick={onBack}>
        <ChevronLeft aria-hidden="true" />
        Встречи
      </button>
      <h1>Настройки</h1>
      {TABS.map(({ id, title, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className={id === tab ? "set-item on" : "set-item"}
          aria-current={id === tab ? "page" : undefined}
          onClick={() => onTab(id)}
        >
          <span className={`set-icon tab-${id}`}>
            <Icon aria-hidden="true" />
          </span>
          {title}
        </button>
      ))}
    </nav>
  );
}

type Save = (patch: (s: AppSettings) => AppSettings) => void;
interface PageProps {
  s: AppSettings;
  save: Save;
}

/// Настройки: сохраняются сразу, отдельной кнопки «Сохранить» нет.
export function SettingsPage({ tab, onClose }: { tab: SettingsTab; onClose: () => void }) {
  const [s, setS] = useState<AppSettings>(() => getSettings());
  // Настройки могли измениться снаружи (словарь учится на правках, сервер
  // сменил модель) — страница показывает и сохраняет поверх свежих.
  useEffect(() => {
    const on = () => setS(getSettings());
    window.addEventListener(SETTINGS_EVENT, on);
    return () => window.removeEventListener(SETTINGS_EVENT, on);
  }, []);

  const save: Save = (patch) => {
    const before = getSettings();
    const next = patch(before);
    saveSettings(next);
    // Что должно подействовать прямо сейчас, а не при следующем запуске.
    if (next.hotkey !== before.hotkey) void api.updateHotkey(next.hotkey).catch(() => {});
    if (next.notifications !== before.notifications) {
      void api.setNotifications(next.notifications).catch(() => {});
      // Включили — пробное уведомление (на Mac заодно запрос разрешения).
      if (next.notifications) void api.testNotification().catch(() => {});
    }
    if (next.autoRecord !== before.autoRecord) {
      const a = next.autoRecord;
      void api
        .setAutorecord(a.enabled, resolveProcesses(a.apps), a.autoStop, a.startDelaySecs, a.minKeepSecs)
        .catch(() => {});
    }
  };

  // Esc — назад к встречам (если не открыт лист и не печатают в поле).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".overlay, .menu")) return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        el.blur();
        return;
      }
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="scroll settings" key={tab}>
      <article className="page">
        <h2 className="page-title">{TABS.find((t) => t.id === tab)!.title}</h2>
        {tab === "rec" && <RecPage s={s} save={save} />}
        {tab === "asr" && <AsrPage s={s} save={save} />}
        {tab === "ai" && <AiPage s={s} save={save} />}
        {tab === "app" && <AppPage />}
      </article>
    </div>
  );
}

// ── Запись ──
const TRAY = "Запись можно начать и остановить кнопкой в Memiro или через значок в трее.";

/// Почему в Wayland клавиша не работает из других окон.
function hotkeyWhyNot(portal: HotkeyStatus["portal"]): string {
  switch (portal) {
    case "blocked":
      return `Из других окон не сработает: Memiro запущен в песочнице, её правила не пропускают запрос на общее сочетание клавиш. ${TRAY}`;
    case "unavailable":
      return `Из других окон не сработает: этот рабочий стол не даёт программам общих сочетаний клавиш в сеансе Wayland. ${TRAY}`;
    case "denied":
      return `Система не дала разрешения на работу из других окон. ${TRAY}`;
    case "failed":
      return `Включить работу из других окон не удалось: система не приняла запрос. ${TRAY}`;
    default:
      return "Чтобы сочетание работало и из других окон, нужно разрешение системы.";
  }
}

/// Сочетание клавиш записи: что назначено и откуда оно сработает.
function HotkeyGroup({ s, save }: PageProps) {
  const status = useHotkeyStatus();
  const everywhere = (on: boolean) => {
    save((p) => ({ ...p, hotkeyEverywhere: on }));
    void api
      .hotkeyEverywhere(on)
      // Отказ — не спрашивать при каждом запуске.
      .then((r) => {
        if (on && r.portal === "denied") save((p) => ({ ...p, hotkeyEverywhere: false }));
      })
      .catch(() => {});
  };
  const capture = <HotkeyCapture value={s.hotkey} onChange={(v) => save((p) => ({ ...p, hotkey: v }))} />;

  if (status.mode === "global") {
    return (
      <Group
        foot={`Сочетание работает из любого окна: первое нажатие начинает запись, второе останавливает. То же — в значке ${isMac ? "в строке меню" : "в трее"}.`}
      >
        <Cell title="Начать и остановить запись">{capture}</Cell>
      </Group>
    );
  }
  const portal = status.mode === "portal";
  const asking = status.portal === "asking";
  const canAsk = portal || asking || ["ready", "denied", "failed"].includes(status.portal);
  return (
    <Group
      foot={
        portal
          ? `${status.trigger ? "Сочетание работает из любого окна: первое нажатие начинает запись, второе останавливает." : "Сочетание не назначено."} Сменить его можно в настройках системы: «Приложения» → Memiro.`
          : s.hotkey
            ? `Сочетание работает, когда открыто окно Memiro: первое нажатие начинает запись, второе останавливает. ${hotkeyWhyNot(status.portal)}`
            : TRAY
      }
    >
      <Cell title="Начать и остановить запись">
        {portal ? (
          <span className="keys">
            {accelKeys(status.trigger ?? "").map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
        ) : (
          capture
        )}
      </Cell>
      {canAsk && (portal || s.hotkey) && (
        <Cell title="Работать из других окон" sub={asking ? "Ответьте в окне системы." : undefined}>
          <Switch on={portal || asking} onChange={everywhere} label="Работать из других окон" />
        </Cell>
      )}
    </Group>
  );
}

function RecPage({ s, save }: PageProps) {
  const [proc, setProc] = useState("");
  const a = s.autoRecord;
  const ar = (patch: Partial<AppSettings["autoRecord"]>) =>
    save((p) => ({ ...p, autoRecord: { ...p.autoRecord, ...patch } }));
  const toggleApp = (key: string) =>
    ar({ apps: a.apps.includes(key) ? a.apps.filter((x) => x !== key) : [...a.apps, key] });
  const addProc = () => {
    const name = proc.trim();
    setProc("");
    if (name && !a.apps.includes(name)) ar({ apps: [...a.apps, name] });
  };
  // Звонки распознаются по аудио-сессиям Windows; на Mac и Linux раздел скрыт.
  const canDetect = platform === "windows";
  const on = a.enabled && canDetect;

  return (
    <>
      <HotkeyGroup s={s} save={save} />

      <Group>
        <Cell title="Расшифровывать сразу после записи" sub="Затем, если подключён ИИ, встреча получит название и итоги.">
          <Switch
            on={s.autoTranscribe !== false}
            onChange={(v) => save((p) => ({ ...p, autoTranscribe: v }))}
            label="Расшифровывать сразу после записи"
          />
        </Cell>
        <Cell title="Уведомления о записи" sub={`О начале и конце, когда запись запущена сочетанием клавиш.${isMac ? " macOS спросит разрешение." : ""}`}>
          <Switch
            on={s.notifications}
            onChange={(v) => save((p) => ({ ...p, notifications: v }))}
            label="Уведомления о записи"
          />
        </Cell>
      </Group>

      {isMac && <MacPermissions onOpenSetup={() => window.dispatchEvent(new Event("memiro-mac-setup"))} />}

      {canDetect && (
        <Group
          title="Автоматическая запись"
          foot="Memiro начинает запись, когда выбранное приложение занимает микрофон. Для звонков в браузере (Meet, Телемост) учитывается микрофон браузера."
        >
          <Cell title="Записывать звонки сами">
            <Switch on={on} onChange={(v) => ar({ enabled: v })} label="Записывать звонки сами" />
          </Cell>
          {on && (
            <>
              <Cell title="Останавливать, когда звонок закончился">
                <Switch on={a.autoStop} onChange={(v) => ar({ autoStop: v })} label="Останавливать запись по завершении звонка" />
              </Cell>
              <Cell title="Задержка перед стартом" sub="Отсекает короткие звуки уведомлений." htmlFor="ar-delay">
                <input
                  id="ar-delay"
                  className="num-input"
                  type="number"
                  min={0}
                  max={60}
                  value={a.startDelaySecs}
                  onChange={(e) => ar({ startDelaySecs: Math.max(0, Number(e.target.value) || 0) })}
                />
                <span className="unit">с</span>
              </Cell>
              <Cell title="Не сохранять записи короче" sub="0 — сохранять все." htmlFor="ar-min">
                <input
                  id="ar-min"
                  className="num-input"
                  type="number"
                  min={0}
                  max={120}
                  value={a.minKeepSecs}
                  onChange={(e) => ar({ minKeepSecs: Math.max(0, Number(e.target.value) || 0) })}
                />
                <span className="unit">с</span>
              </Cell>
            </>
          )}
        </Group>
      )}

      {on && (
        <Group title="В каких приложениях">
          {AUTO_RECORD_APPS.map((app) => (
            <label className="cell check-cell" key={app.key}>
              <span className="cell-title">{app.label}</span>
              <input type="checkbox" checked={a.apps.includes(app.key)} onChange={() => toggleApp(app.key)} />
            </label>
          ))}
          {customProcs(a.apps).map((name) => (
            <Cell title={name} key={name}>
              <button type="button" className="icon-btn" onClick={() => toggleApp(name)} aria-label={`Убрать ${name}`} title="Убрать">
                <X aria-hidden="true" />
              </button>
            </Cell>
          ))}
          <Cell title="Другое приложение" htmlFor="ar-proc">
            <input
              id="ar-proc"
              className="text-input"
              value={proc}
              onChange={(e) => setProc(e.target.value)}
              placeholder="Viber.exe"
              onKeyDown={(e) => {
                if (e.key === "Enter") addProc();
              }}
            />
            <button type="button" className="btn" disabled={!proc.trim()} onClick={addProc}>
              Добавить
            </button>
          </Cell>
        </Group>
      )}
    </>
  );
}

// ── Распознавание ──
function AsrPage({ s, save }: PageProps) {
  // Проверка распознавания на сервере ИИ: null | busy | ok | текст ошибки.
  const [check, setCheck] = useState<string | null>(null);
  const w = s.whisper;
  const wh = (patch: Partial<AppSettings["whisper"]>) => save((p) => ({ ...p, whisper: { ...p.whisper, ...patch } }));
  const server = w.engine === "server";
  return (
    <>
      <Group
        foot={
          server
            ? "Запись уходит на ваш сервер ИИ (раздел «ИИ»): на шумных записях это обычно точнее, но звук покидает компьютер. Сервер должен поддерживать метод /audio/transcriptions. Голоса разделяются на компьютере."
            : "Звук не покидает компьютер."
        }
      >
        <Cell title="Где распознавать">
          <Segmented
            label="Где распознавать"
            value={server ? "server" : "local"}
            onChange={(v) => wh({ engine: v })}
            options={[
              { value: "local", label: "На компьютере" },
              {
                value: "server",
                label: "На сервере ИИ",
                disabled: !isAiConfigured(s),
                title: isAiConfigured(s) ? undefined : "Сначала подключите сервер в разделе «ИИ»",
              },
            ]}
          />
        </Cell>
        {server && (
          <Cell
            title="Модель на сервере"
            htmlFor="asr-server-model"
            sub={
              check === "ok" ? (
                <span className="ok">Сервер распознаёт речь</span>
              ) : check && check !== "busy" ? (
                <span className="bad">{check}</span>
              ) : undefined
            }
          >
            <input
              id="asr-server-model"
              className="text-input"
              value={w.serverModel ?? ""}
              placeholder="whisper-1"
              onChange={(e) => wh({ serverModel: e.target.value })}
            />
            <button
              type="button"
              className="btn"
              disabled={check === "busy"}
              onClick={() => {
                setCheck("busy");
                api
                  .cloudAsrCheck(s.ai, w.serverModel)
                  .then(() => setCheck("ok"))
                  .catch((e) => setCheck(String(e)));
              }}
            >
              {check === "busy" ? "Проверяю…" : "Проверить"}
            </button>
          </Cell>
        )}
      </Group>

      <ModelsManager selected={w.model || DEFAULT_MODEL} onSelect={(id) => wh({ model: id })} />

      <Group
        title="Словарь"
        foot="По строке или через запятую: имена, термины, команды. Memiro пишет их так, как здесь: «джира» станет Jira. Популярные сервисы уже знает."
      >
        <textarea
          className="cell-area"
          aria-label="Словарь: термины, имена, команды"
          rows={3}
          value={w.vocabulary ?? ""}
          onChange={(e) => wh({ vocabulary: e.target.value })}
          placeholder={"Jira, Kubernetes, CI/CD\nАлексей Петров, ООО «Вектор»"}
        />
      </Group>

      <Group
        title="Выучено из ваших правок"
        foot="Когда вы исправляете реплику, термины и имена попадают сюда и учитываются дальше: «как распознано => как правильно». Лишнее можно удалить."
      >
        <textarea
          className="cell-area"
          aria-label="Выучено из ваших правок"
          rows={3}
          value={w.learned ?? ""}
          onChange={(e) => wh({ learned: e.target.value })}
          placeholder="Пока пусто"
        />
      </Group>

      <Group foot="Запись хранится дословно: выбор действует на показ, копирование, экспорт и текст для ИИ, его можно сменить в любой момент.">
        <Cell title="Нецензурная лексика">
          <Segmented
            label="Нецензурная лексика"
            value={s.profanity === "verbatim" ? "verbatim" : "censor"}
            onChange={(v) => save((p) => ({ ...p, profanity: v }))}
            options={[
              { value: "censor", label: "Скрывать", title: "Вместо слова — «[нецензурно]»" },
              { value: "verbatim", label: "Дословно" },
            ]}
          />
        </Cell>
        <Cell title="Язык разговора" sub="Для английской встречи выберите English в её меню «⋯».">
          <span className="cell-value">Русский</span>
        </Cell>
      </Group>

      <Group title="Свой whisper" foot="Если путь указан, вместо встроенного движка работает эта программа.">
        <Cell title="Путь к whisper-CLI" htmlFor="asr-cli">
          <input
            id="asr-cli"
            className="text-input wide"
            value={w.whisperPath}
            onChange={(e) => wh({ whisperPath: e.target.value })}
            placeholder={platform === "windows" ? "C:\\tools\\whisper-cli.exe" : "/usr/local/bin/whisper-cli"}
          />
        </Cell>
      </Group>
    </>
  );
}

// ── ИИ ──
function AiPage({ s, save }: PageProps) {
  const [check, setCheck] = useState<AiCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const ai = (patch: Partial<AppSettings["ai"]>) => save((p) => ({ ...p, ai: { ...p.ai, ...patch } }));
  const auto = (patch: Partial<AppSettings["aiAuto"]>) => save((p) => ({ ...p, aiAuto: { ...p.aiAuto, ...patch } }));

  const run = async () => {
    setChecking(true);
    setCheck(null);
    try {
      const r = await api.aiCheck(s.ai);
      setCheck(r);
      // Модель не указана или исчезла с сервера — подставляем актуальную.
      if (r.ok && r.model && (!s.ai.model.trim() || r.changed)) ai({ model: r.model });
    } catch (e) {
      setCheck({ ok: false, models: [], model: "", changed: false, latency_ms: 0, error: String(e) });
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <Group title="Сервер" foot={`Подойдёт любой сервер с интерфейсом OpenAI. ${
          s.whisper.engine === "server"
            ? "На него уходит текст разговора и звук: в разделе «Распознавание» выбран сервер."
            : "На него уходит только текст разговора."
        } Если ключ не нужен, впишите любой.`}>
        <Cell title="Адрес" htmlFor="ai-url">
          <input
            id="ai-url"
            className="text-input wide"
            value={s.ai.base_url}
            onChange={(e) => ai({ base_url: e.target.value })}
            placeholder="https://api.openai.com/v1"
            spellCheck={false}
          />
        </Cell>
        <Cell title="Ключ" htmlFor="ai-key">
          <input
            id="ai-key"
            className="text-input wide"
            type="password"
            value={s.ai.api_key}
            onChange={(e) => ai({ api_key: e.target.value })}
            placeholder="sk-…"
          />
        </Cell>
        <Cell title="Модель" htmlFor="ai-model">
          <input
            id="ai-model"
            className="text-input wide"
            value={s.ai.model}
            onChange={(e) => ai({ model: e.target.value })}
            placeholder="та, что сейчас на сервере"
            spellCheck={false}
          />
        </Cell>
        {check?.ok && check.models.length > 1 && (
          <div className="cell chips" role="radiogroup" aria-label="Модели на сервере">
            {check.models.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={m === s.ai.model}
                className={m === s.ai.model ? "chip on" : "chip"}
                onClick={() => ai({ model: m })}
              >
                {m}
              </button>
            ))}
          </div>
        )}
        <Cell
          title="Подключение"
          sub={
            check ? (
              check.ok ? (
                <span className="ok">
                  Сервер отвечает, {check.latency_ms} мс
                  {check.changed && ". Модель на сервере обновилась, выбрана актуальная"}
                </span>
              ) : (
                <span className="bad">Не удалось подключиться: {check.error}</span>
              )
            ) : undefined
          }
        >
          <button type="button" className="btn" onClick={() => void run()} disabled={checking || !s.ai.base_url || !s.ai.api_key}>
            {checking ? "Проверяю…" : "Проверить"}
          </button>
        </Cell>
        <Cell title="Следовать за моделью сервера" sub="Появилась новая модель — Memiro перейдёт на неё и сообщит.">
          <Switch on={s.aiAuto.followModel} onChange={(v) => auto({ followModel: v })} label="Следовать за моделью сервера" />
        </Cell>
      </Group>

      <Group title="После расшифровки">
        <Cell title="Давать название встрече" sub="А также участников и тему. Названия, заданные вами, не меняются.">
          <Switch on={s.aiAuto.title} onChange={(v) => auto({ title: v })} label="Давать название встрече" />
        </Cell>
        <Cell title="Собирать итоги" sub="Главное, решения, задачи.">
          <Switch on={s.aiAuto.summary} onChange={(v) => auto({ summary: v })} label="Собирать итоги" />
        </Cell>
        <Cell title="Исправлять ошибки распознавания" sub="Слова, термины и пунктуация по смыслу. Ваши правки не трогаются, всё можно вернуть.">
          <Switch
            on={s.aiAuto.correct === true}
            onChange={(v) => auto({ correct: v })}
            label="Исправлять ошибки распознавания"
          />
        </Cell>
      </Group>
    </>
  );
}

// ── Приложение ──
function AppPage() {
  const [theme, setTheme] = useState<ThemePref>(() => getThemePref());
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState("");
  // Вне Tauri (превью в браузере) версии нет — просто не показываем номер.
  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);
  // Нашлось обновление — App покажет окно «Доступно обновление».
  const checkNow = async () => {
    setUpdate("Проверяю…");
    const u = await findUpdate();
    if (u) {
      setUpdate(`Доступна версия ${u.version}`);
      window.dispatchEvent(new Event("memiro-check-updates"));
    } else {
      setUpdate("У вас последняя версия");
    }
  };
  return (
    <>
      <Group>
        <Cell title="Оформление">
          <Segmented
            label="Оформление"
            value={theme}
            onChange={(v) => {
              setThemePref(v);
              setTheme(v);
            }}
            options={[
              { value: "system", label: "Как в системе" },
              { value: "light", label: "Светлое" },
              { value: "dark", label: "Тёмное" },
            ]}
          />
        </Cell>
      </Group>

      <Group
        title="Помощь"
        foot="К отчёту об ошибке можно приложить диагностику: версию, систему и журнал, без ключей и текста разговоров."
      >
        <Cell title="Обновления" sub={update || (version ? `Версия ${version}` : undefined)}>
          <button type="button" className="btn" onClick={() => void checkNow()}>
            Проверить
          </button>
        </Cell>
        <Cell title="Нашли ошибку?">
          <button type="button" className="btn" onClick={() => openBugReport()}>
            Сообщить
          </button>
        </Cell>
        <Cell title="Журнал работы">
          <CopyLogButton className="btn" />
        </Cell>
      </Group>

      <div className="about">
        <MemiroMark size={34} />
        <p>
          <b>Memiro AI{version ? ` ${version}` : ""}</b>
          Записи, расшифровка и разделение голосов остаются на этом компьютере. Открытый код.
        </p>
      </div>
    </>
  );
}
