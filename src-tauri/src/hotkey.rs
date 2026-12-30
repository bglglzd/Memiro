//! Клавиша «начать/остановить запись»: кто её ловит.
//!
//! Windows, Mac и X11 — глобальный захват (`tauri-plugin-global-shortcut`),
//! режим `Global`. В сеансе Wayland захват X11 видит только окна XWayland,
//! поэтому там два пути:
//! - `Window` — клавишу ловит само окно Memiro (фронтенд, `src/hotkey.ts`) и
//!   зовёт `hotkey_pressed`;
//! - `Portal` — портал рабочего стола `org.freedesktop.portal.GlobalShortcuts`:
//!   работает из любых окон, но требует согласия человека в окне системы.
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Runtime};

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Global,
    Window,
    Portal,
}

/// Что известно о портале — по этому интерфейс объясняет, почему клавиша не
/// работает из других окон.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PortalState {
    /// Ещё не спрашивали.
    Unknown,
    /// Рабочий стол умеет, можно просить разрешение.
    Ready,
    /// Окно системы с вопросом открыто.
    Asking,
    /// Человек отказал или закрыл окно системы.
    Denied,
    /// Песочница не пропускает вызов.
    Blocked,
    /// Рабочий стол не умеет.
    Unavailable,
    /// Портал есть, но запрос не принял (или связь с ним пропала).
    Failed,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct HotkeyStatus {
    pub mode: Mode,
    pub portal: PortalState,
    /// Сочетание, назначенное системой (режим `Portal`).
    pub trigger: Option<String>,
}

struct Inner {
    status: HotkeyStatus,
    accelerator: String,
    /// Номер включения портала: прежний поток, увидев чужой номер, молча уходит.
    #[cfg(target_os = "linux")]
    generation: u64,
    #[cfg(target_os = "linux")]
    conn: Option<zbus::blocking::Connection>,
}

pub struct HotkeyState {
    inner: Mutex<Inner>,
    last_press: Mutex<Option<Instant>>,
}

/// Одно нажатие может прийти и из окна, и через захват X11 (окно в XWayland).
const SAME_PRESS: Duration = Duration::from_millis(300);

pub fn is_wayland() -> bool {
    cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some()
}

impl HotkeyState {
    pub fn new(wayland: bool) -> Self {
        Self {
            inner: Mutex::new(Inner {
                status: HotkeyStatus {
                    mode: if wayland { Mode::Window } else { Mode::Global },
                    portal: PortalState::Unknown,
                    trigger: None,
                },
                accelerator: String::new(),
                #[cfg(target_os = "linux")]
                generation: 0,
                #[cfg(target_os = "linux")]
                conn: None,
            }),
            last_press: Mutex::new(None),
        }
    }

    fn status(&self) -> HotkeyStatus {
        self.inner.lock().unwrap().status.clone()
    }

    /// Новое ли это нажатие. Вне Wayland источник один — всегда да.
    fn fresh_press(&self, now: Instant) -> bool {
        if self.status().mode == Mode::Global {
            return true;
        }
        let mut last = self.last_press.lock().unwrap();
        let fresh = last.is_none_or(|t| now.duration_since(t) >= SAME_PRESS);
        *last = Some(now);
        fresh
    }
}

/// Нажатие клавиши из любого источника.
pub fn pressed<R: Runtime>(app: &AppHandle<R>) {
    if app.state::<HotkeyState>().fresh_press(Instant::now()) {
        crate::toggle_and_notify(app);
    }
}

/// Нажатие, пойманное окном Memiro.
#[tauri::command]
pub async fn hotkey_pressed(app: AppHandle) {
    in_background(app, |app| {
        if app.state::<HotkeyState>().status().mode == Mode::Window {
            pressed(app);
        }
        app.state::<HotkeyState>().status()
    })
    .await;
}

/// Остановка записи и разговор с порталом могут длиться — не на главном потоке.
async fn in_background(app: AppHandle, f: impl FnOnce(&AppHandle) -> HotkeyStatus + Send + 'static) -> HotkeyStatus {
    let handle = app.clone();
    match tauri::async_runtime::spawn_blocking(move || f(&handle)).await {
        Ok(status) => status,
        Err(_) => app.state::<HotkeyState>().status(),
    }
}

/// Захват через `tauri-plugin-global-shortcut`. Пока клавишу держит портал,
/// захват снят: иначе из окон XWayland нажатие пришло бы дважды.
fn apply_grab<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    use std::str::FromStr;
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    let (accelerator, mode) = {
        let state = app.state::<HotkeyState>();
        let inner = state.inner.lock().unwrap();
        (inner.accelerator.clone(), inner.status.mode)
    };
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if accelerator.is_empty() || mode == Mode::Portal {
        return Ok(());
    }
    let shortcut = Shortcut::from_str(&accelerator)
        .map_err(|e| format!("неверное сочетание «{accelerator}»: {e}"))?;
    gs.register(shortcut).map_err(|e| e.to_string())
}

/// Меняет клавишу старт/стоп записи. Снимает все прежние и регистрирует новую
/// из акселератора (напр. "Ctrl+Shift+R"). Пустая строка или None — выключает.
#[tauri::command]
pub fn update_hotkey(app: AppHandle, accelerator: Option<String>) -> Result<(), String> {
    app.state::<HotkeyState>().inner.lock().unwrap().accelerator =
        accelerator.unwrap_or_default().trim().to_string();
    apply_grab(&app)
}

/// Кто сейчас ловит клавишу. В Wayland при первом вызове узнаёт, даст ли
/// рабочий стол общую клавишу (без окон и вопросов человеку).
#[tauri::command]
pub async fn hotkey_status(app: AppHandle) -> HotkeyStatus {
    in_background(app, known_status).await
}

fn known_status(app: &AppHandle) -> HotkeyStatus {
    let state = app.state::<HotkeyState>();
    #[cfg(target_os = "linux")]
    if state.status().mode == Mode::Window && state.status().portal == PortalState::Unknown {
        let found = portal::probe();
        let mut inner = state.inner.lock().unwrap();
        if inner.status.portal == PortalState::Unknown {
            inner.status.portal = found;
        }
    }
    state.status()
}

/// Включает клавишу из любых окон через портал (первый раз система покажет
/// своё окно с вопросом) или выключает её. Возвращает, что получилось.
#[tauri::command]
pub async fn hotkey_everywhere(app: AppHandle, enabled: bool) -> HotkeyStatus {
    in_background(app, move |app| {
        #[cfg(target_os = "linux")]
        if is_wayland() {
            portal::stop(app);
            if enabled {
                portal::start(app);
            }
        }
        #[cfg(not(target_os = "linux"))]
        let _ = enabled;
        app.state::<HotkeyState>().status()
    })
    .await
}

/// Меняет состояние и сообщает фронтенду событием `hotkey-changed`.
#[cfg(target_os = "linux")]
fn set_status<R: Runtime>(app: &AppHandle<R>, generation: u64, status: HotkeyStatus) -> bool {
    let state = app.state::<HotkeyState>();
    let regrab = {
        let mut inner = state.inner.lock().unwrap();
        if inner.generation != generation {
            return false;
        }
        let regrab = inner.status.mode != status.mode;
        inner.status = status.clone();
        regrab
    };
    if regrab {
        let _ = apply_grab(app);
    }
    let _ = app.emit("hotkey-changed", status);
    true
}

#[cfg(target_os = "linux")]
mod portal {
    use super::*;
    use std::collections::HashMap;
    use std::sync::mpsc;
    use zbus::blocking::{connection::Builder, Connection, MessageIterator};
    use zbus::zvariant::{ObjectPath, OwnedObjectPath, OwnedValue, Value};

    const BUS: &str = "org.freedesktop.portal.Desktop";
    const PATH: &str = "/org/freedesktop/portal/desktop";
    const IFACE: &str = "org.freedesktop.portal.GlobalShortcuts";
    const SHORTCUT: &str = "toggle-recording";
    /// Имена .desktop: из нашего .deb и из ярлыка песочницы. Портал запоминает
    /// согласие за приложением и без имени запрос не принимает.
    const APP_IDS: [&str; 2] = ["Memiro AI", "Memiro"];
    /// Удержание клавиши шлёт `Activated` повторно, пока её не отпустят.
    const REPEAT_GAP: Duration = Duration::from_millis(1000);

    type Options<'a> = HashMap<&'a str, Value<'a>>;
    type Shortcuts = Vec<(String, HashMap<String, OwnedValue>)>;

    /// Портал не дал клавишу: причина для интерфейса и подробность для лога.
    struct Refusal(PortalState, String);

    impl From<zbus::Error> for Refusal {
        fn from(e: zbus::Error) -> Self {
            let state = match &e {
                zbus::Error::MethodError(name, ..) => classify(name.as_str()),
                _ => PortalState::Failed,
            };
            Refusal(state, e.to_string())
        }
    }

    impl From<zbus::zvariant::Error> for Refusal {
        fn from(e: zbus::zvariant::Error) -> Self {
            Refusal(PortalState::Failed, e.to_string())
        }
    }

    pub(super) fn classify(error: &str) -> PortalState {
        match error.strip_prefix("org.freedesktop.DBus.Error.") {
            Some("AccessDenied") => PortalState::Blocked,
            Some("ServiceUnknown" | "NameHasNoOwner" | "UnknownInterface" | "UnknownMethod" | "UnknownObject") => {
                PortalState::Unavailable
            }
            Some(e) if e.starts_with("Spawn.") => PortalState::Unavailable,
            _ => PortalState::Failed,
        }
    }

    fn connect() -> zbus::Result<Connection> {
        let conn = Builder::session()?.method_timeout(Duration::from_secs(10)).build()?;
        // Представиться порталу надо до других вызовов. Старый портал так не
        // умеет — тогда он узнаёт приложение по ярлыку, из которого оно запущено.
        for id in APP_IDS {
            let known = conn.call_method(
                Some(BUS),
                PATH,
                Some("org.freedesktop.host.portal.Registry"),
                "Register",
                &(id, Options::new()),
            );
            if known.is_ok() {
                break;
            }
        }
        Ok(conn)
    }

    fn create_session(conn: &Connection) -> zbus::Result<OwnedObjectPath> {
        let options: Options = HashMap::from([
            ("handle_token", Value::from("memiro_session_request")),
            ("session_handle_token", Value::from("memiro")),
        ]);
        conn.call_method(Some(BUS), PATH, Some(IFACE), "CreateSession", &(options,))?
            .body()
            .deserialize()
    }

    /// Ждёт ответ портала на запрос `request`.
    fn response(messages: &mut MessageIterator, request: &OwnedObjectPath) -> Result<HashMap<String, OwnedValue>, Refusal> {
        for message in messages {
            let message = message?;
            let header = message.header();
            if header.member().is_some_and(|m| m == "Response") && header.path().is_some_and(|p| p == &**request) {
                let (code, results): (u32, HashMap<String, OwnedValue>) = message.body().deserialize()?;
                return match code {
                    0 => Ok(results),
                    _ => Err(Refusal(PortalState::Denied, format!("ответ портала {code}"))),
                };
            }
        }
        Err(Refusal(PortalState::Failed, "связь с порталом закрыта".into()))
    }

    /// Даст ли рабочий стол общую клавишу. Окон не показывает: сеанс портала
    /// создаётся и сразу закрывается вместе с соединением.
    pub fn probe() -> PortalState {
        match connect().and_then(|conn| create_session(&conn).map(|_| ())) {
            Ok(()) => PortalState::Ready,
            Err(e) => Refusal::from(e).0,
        }
    }

    pub fn stop<R: Runtime>(app: &AppHandle<R>) {
        let state = app.state::<HotkeyState>();
        let (generation, conn, was_on) = {
            let mut inner = state.inner.lock().unwrap();
            inner.generation += 1;
            (
                inner.generation,
                inner.conn.take(),
                inner.status.mode == Mode::Portal || inner.status.portal == PortalState::Asking,
            )
        };
        if let Some(conn) = conn {
            let _ = conn.close();
        }
        if was_on {
            set_status(app, generation, window(PortalState::Ready));
        }
    }

    fn window(portal: PortalState) -> HotkeyStatus {
        HotkeyStatus { mode: Mode::Window, portal, trigger: None }
    }

    /// Запускает поток, который держит связь с порталом, и ждёт, чем кончится
    /// первый запрос (в том числе ответа человека в окне системы).
    pub fn start<R: Runtime>(app: &AppHandle<R>) {
        let generation = app.state::<HotkeyState>().inner.lock().unwrap().generation;
        set_status(app, generation, window(PortalState::Asking));
        let (done, first) = mpsc::channel();
        let app = app.clone();
        std::thread::spawn(move || {
            // Портал перезапустился — согласие он помнит, привязываем снова.
            // Не привязались ни разу — не повторяем: решает человек.
            let mut worked = false;
            let mut failures = 0;
            loop {
                let mut bound = false;
                let Err(Refusal(state, detail)) = listen(&app, generation, &mut bound, &done);
                if !set_status(&app, generation, window(state)) {
                    return; // выключили или включили заново
                }
                log(&app, &format!("hotkey portal: {state:?}, {detail}"));
                if let Some(conn) = app.state::<HotkeyState>().inner.lock().unwrap().conn.take() {
                    let _ = conn.close();
                }
                let _ = done.send(());
                worked |= bound;
                failures = if bound { 1 } else { failures + 1 };
                if !worked || state != PortalState::Failed || failures > 3 {
                    return;
                }
                std::thread::sleep(Duration::from_secs(3));
            }
        });
        let _ = first.recv();
    }

    fn log<R: Runtime>(app: &AppHandle<R>, line: &str) {
        crate::commands::flog(&app.state::<crate::commands::AppState>().data_root, line);
    }

    fn listen<R: Runtime>(
        app: &AppHandle<R>,
        generation: u64,
        bound: &mut bool,
        done: &mpsc::Sender<()>,
    ) -> Result<std::convert::Infallible, Refusal> {
        let conn = connect()?;
        let accelerator = {
            let state = app.state::<HotkeyState>();
            let mut inner = state.inner.lock().unwrap();
            if inner.generation != generation {
                return Err(Refusal(PortalState::Failed, "уже выключено".into()));
            }
            inner.conn = Some(conn.clone());
            inner.accelerator.clone()
        };
        let mut messages = MessageIterator::from(&conn);
        let dbus = zbus::blocking::fdo::DBusProxy::new(&conn)?;
        for rule in [
            format!("type='signal',sender='{BUS}'"),
            format!("type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='{BUS}'"),
        ] {
            dbus.add_match_rule(rule.as_str().try_into()?).map_err(zbus::Error::from)?;
        }

        let request = create_session(&conn)?;
        let session = response(&mut messages, &request)?
            .get("session_handle")
            .and_then(|v| String::try_from(v.clone()).ok())
            .and_then(|s| ObjectPath::try_from(s).ok())
            .ok_or_else(|| Refusal(PortalState::Failed, "портал не назвал сеанс".into()))?;

        let mut about: Options = HashMap::from([("description", Value::from("Начать и остановить запись"))]);
        if let Some(trigger) = to_trigger(&accelerator) {
            about.insert("preferred_trigger", Value::from(trigger));
        }
        let options: Options = HashMap::from([("handle_token", Value::from("memiro_bind_request"))]);
        let request: OwnedObjectPath = conn
            .call_method(Some(BUS), PATH, Some(IFACE), "BindShortcuts", &(&session, vec![(SHORTCUT, about)], "", options))?
            .body()
            .deserialize()?;
        let shortcuts = response(&mut messages, &request)?
            .remove("shortcuts")
            .and_then(|v| Shortcuts::try_from(v).ok())
            .unwrap_or_default();
        let trigger = trigger_of(&shortcuts)
            .ok_or_else(|| Refusal(PortalState::Denied, "система не назначила сочетание".into()))?;
        let on = |trigger| HotkeyStatus { mode: Mode::Portal, portal: PortalState::Ready, trigger };
        log(app, &format!("hotkey portal: on, {trigger:?}"));
        set_status(app, generation, on(trigger));
        *bound = true;
        let _ = done.send(());

        let mut held: Option<Instant> = None;
        for message in &mut messages {
            let message = message?;
            let header = message.header();
            let body = message.body();
            match header.member().map(|m| m.as_str()) {
                Some(member @ ("Activated" | "Deactivated")) => {
                    let (from, id, _time, _options): (ObjectPath, String, u64, HashMap<String, OwnedValue>) = body.deserialize()?;
                    if from != session || id != SHORTCUT {
                        continue;
                    }
                    if member == "Deactivated" {
                        held = None;
                        continue;
                    }
                    let now = Instant::now();
                    if held.replace(now).is_none_or(|t| now.duration_since(t) > REPEAT_GAP) {
                        pressed(app);
                    }
                }
                Some("ShortcutsChanged") => {
                    let (from, shortcuts): (ObjectPath, Shortcuts) = body.deserialize()?;
                    if from == session {
                        set_status(app, generation, on(trigger_of(&shortcuts).flatten()));
                    }
                }
                Some("Closed") if header.path().is_some_and(|p| *p == session) => {
                    return Err(Refusal(PortalState::Failed, "система закрыла сеанс".into()));
                }
                Some("NameOwnerChanged") => {
                    return Err(Refusal(PortalState::Failed, "портал перезапущен".into()));
                }
                _ => {}
            }
        }
        Err(Refusal(PortalState::Failed, "связь с порталом закрыта".into()))
    }

    /// Наше сочетание в ответе портала: `None` — не привязано, `Some(None)` —
    /// привязано, но клавиши у него нет (убраны в настройках системы).
    fn trigger_of(shortcuts: &Shortcuts) -> Option<Option<String>> {
        let (_, about) = shortcuts.iter().find(|(id, _)| id == SHORTCUT)?;
        Some(
            about
                .get("trigger_description")
                .and_then(|v| String::try_from(v.clone()).ok())
                .map(|s| from_description(&s))
                .filter(|s| !s.is_empty()),
        )
    }

    /// «Ctrl+Shift+R» → «CTRL+SHIFT+r» (запись портала: имена клавиш из xkb).
    pub(super) fn to_trigger(accelerator: &str) -> Option<String> {
        let mut parts: Vec<&str> = accelerator.split('+').filter(|p| !p.is_empty()).collect();
        let key = parts.pop()?;
        let mut out: Vec<String> = parts
            .into_iter()
            .map(|m| match m {
                "Super" => "LOGO".into(),
                m => m.to_uppercase(),
            })
            .collect();
        out.push(match key {
            "Space" => "space".into(),
            "Enter" => "Return".into(),
            "PageUp" => "Page_Up".into(),
            "PageDown" => "Page_Down".into(),
            "," => "comma".into(),
            "." => "period".into(),
            "/" => "slash".into(),
            "`" => "grave".into(),
            "-" => "minus".into(),
            "=" => "equal".into(),
            k if k.len() == 1 => k.to_lowercase(),
            k => k.into(),
        });
        Some(out.join("+"))
    }

    /// Описание от системы → наша запись. GNOME отвечает «Press
    /// <Control><Shift>r» на языке системы; без угловых скобок — как есть.
    pub(super) fn from_description(text: &str) -> String {
        let Some(start) = text.find('<') else { return text.trim().to_string() };
        let mut rest = text[start..].split_whitespace().next().unwrap_or_default();
        let mut mods = Vec::new();
        while let Some((name, tail)) = rest.strip_prefix('<').and_then(|r| r.split_once('>')) {
            mods.push(match name.to_lowercase().as_str() {
                "control" | "ctrl" | "primary" => "Ctrl",
                "shift" => "Shift",
                "alt" | "mod1" => "Alt",
                "super" | "mod4" => "Super",
                _ => return text.trim().to_string(),
            });
            rest = tail;
        }
        mods.sort_by_key(|m| ["Ctrl", "Shift", "Alt", "Super"].iter().position(|x| x == m));
        let key = match rest.chars().count() {
            1 => rest.to_uppercase(),
            _ => rest.to_string(),
        };
        mods.into_iter().map(String::from).chain([key]).collect::<Vec<_>>().join("+")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_press_from_two_sources_toggles_once() {
        let state = HotkeyState::new(true);
        let t = Instant::now();
        assert!(state.fresh_press(t));
        assert!(!state.fresh_press(t + Duration::from_millis(20)));
        assert!(state.fresh_press(t + Duration::from_millis(400)));
    }

    #[test]
    fn outside_wayland_every_press_counts() {
        let state = HotkeyState::new(false);
        let t = Instant::now();
        assert!(state.fresh_press(t) && state.fresh_press(t));
        assert_eq!(state.status().mode, Mode::Global);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn portal_trigger_round_trip() {
        assert_eq!(portal::to_trigger("Ctrl+Shift+R").as_deref(), Some("CTRL+SHIFT+r"));
        assert_eq!(portal::to_trigger("Super+Alt+PageUp").as_deref(), Some("LOGO+ALT+Page_Up"));
        assert_eq!(portal::to_trigger("Ctrl+,").as_deref(), Some("CTRL+comma"));
        assert_eq!(portal::to_trigger(""), None);
        assert_eq!(portal::from_description("Press <Shift><Control>r"), "Ctrl+Shift+R");
        assert_eq!(portal::from_description("Нажмите <Super>F9 или <Alt>a"), "Super+F9");
        assert_eq!(portal::from_description("Ctrl+Shift+R"), "Ctrl+Shift+R");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn refusal_reasons() {
        use portal::classify;
        assert_eq!(classify("org.freedesktop.DBus.Error.AccessDenied"), PortalState::Blocked);
        assert_eq!(classify("org.freedesktop.DBus.Error.UnknownInterface"), PortalState::Unavailable);
        assert_eq!(classify("org.freedesktop.DBus.Error.Spawn.ServiceNotFound"), PortalState::Unavailable);
        assert_eq!(classify("org.freedesktop.portal.Error.NotAllowed"), PortalState::Failed);
    }
}
