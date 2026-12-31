use crate::background::text;
use crate::shortcut_rules::{Bindings, Chord, Rule, defaults, extended, transition, validate};
use std::{
    fs, io,
    path::{Path, PathBuf},
    ptr::null_mut,
    sync::{Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, Manager, State,
    async_runtime::{Sender, channel},
};
use windows_sys::Win32::{
    System::Threading::GetCurrentThreadId,
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

#[derive(Clone, serde::Serialize)]
pub struct Settings {
    rules: Vec<Rule>,
    error: String,
}
struct Change {
    rules: Vec<Rule>,
    reply: Sender<Result<(), String>>,
}
pub struct Shortcuts {
    thread_id: u32,
    pending: Mutex<Option<Change>>,
    current: Mutex<Settings>,
    recording: Mutex<Option<Instant>>,
}

// While the page records a key, a mapping that is already on would swallow the
// press and fire. Its keys go to the page instead. A page that never ends the
// recording holds the mappings up for a minute at most, and only in its window.
#[tauri::command]
pub fn record_shortcuts(state: State<'_, Shortcuts>, on: bool) {
    *state.recording.lock().unwrap() = on.then(Instant::now);
}

fn recorded(app: &AppHandle, state: &Shortcuts, source: Chord) -> bool {
    let on = state
        .recording
        .lock()
        .unwrap()
        .is_some_and(|since| since.elapsed() < Duration::from_secs(60));
    let focused = || {
        app.get_webview_window("main")
            .is_some_and(|w| w.is_focused().unwrap_or(false))
    };
    on && focused()
        && app
            .emit_to("main", "shortcut-recorded", source.name())
            .is_ok()
}

#[tauri::command]
pub fn read_shortcuts(state: State<'_, Shortcuts>) -> Settings {
    state.current.lock().unwrap().clone()
}

#[tauri::command]
pub async fn save_shortcuts(state: State<'_, Shortcuts>, rules: Vec<Rule>) -> Result<(), String> {
    validate(&rules)?;
    let (reply, mut rx) = channel(1);
    {
        let mut slot = state.pending.try_lock().map_err(|_| "已有待确认的设置")?;
        if slot.is_some() {
            return Err("已有待确认的设置".into());
        }
        *slot = Some(Change { rules, reply });
        if unsafe { PostThreadMessageW(state.thread_id, WM_APP, 0, 0) } == 0 {
            *slot = None;
            return Err("无法连接快捷键服务，请重启客户端".into());
        }
    }
    rx.recv().await.ok_or("快捷键服务已退出")?
}

fn load(path: &Path) -> Result<Vec<Rule>, String> {
    let rules = match fs::read(path) {
        Ok(bytes) => {
            serde_json::from_slice::<Vec<Rule>>(&bytes).map_err(|_| "快捷键配置格式错误")?
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => defaults(),
        Err(_) => return Err("无法读取快捷键配置".into()),
    };
    validate(&rules)?;
    Ok(rules)
}

fn persist(path: &Path, rules: &[Rule]) -> Result<(), String> {
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let write = || -> io::Result<()> {
        fs::create_dir_all(path.parent().unwrap())?;
        fs::write(&tmp, serde_json::to_vec(rules)?)?;
        fs::rename(&tmp, path)
    };
    write().map_err(|_| {
        let _ = fs::remove_file(tmp);
        "无法保存本机快捷键配置".into()
    })
}

fn confirm(rules: &[Rule]) -> bool {
    let mut message = String::from(text(
        "保存本机快捷键配置？\n以下映射在 AnyPath 运行时全局生效。\n",
        "Save the hotkeys of this device?\nThese mappings work everywhere while AnyPath runs.\n",
    ));
    for rule in rules.iter().filter(|r| r.enabled) {
        message.push_str(&format!("\n{} → {}", rule.from, rule.to));
    }
    if !rules.iter().any(|r| r.enabled) {
        message.push_str(text("\n全部停用", "\nAll off"))
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (body, title) = (
        wide(&message),
        wide(text("AnyPath · 按键重映射", "AnyPath · Key remapping")),
    );
    unsafe {
        MessageBoxW(
            null_mut(),
            body.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_SETFOREGROUND,
        ) == IDYES
    }
}

fn register(key: Chord, on: bool) -> Result<(), String> {
    // Both registration and removal run on the thread owning the message queue.
    unsafe {
        if on {
            if RegisterHotKey(
                null_mut(),
                key.id(),
                key.mods | MOD_NOREPEAT,
                key.key as u32,
            ) == 0
            {
                return Err(format!(
                    "{} 已被占用或被系统保留，请更换原快捷键",
                    key.name()
                ));
            }
        } else {
            UnregisterHotKey(null_mut(), key.id());
        }
    }
    Ok(())
}

fn send(source: Chord, target: Chord) -> Result<(), String> {
    // Only query keys involved in the chord, after Windows delivered WM_HOTKEY.
    let start = Instant::now();
    let foreground = unsafe { GetForegroundWindow() };
    while [
        source.key, target.key, VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN,
    ]
    .iter()
    .any(|&k| unsafe { GetAsyncKeyState(k as i32) < 0 })
    {
        if start.elapsed() > Duration::from_secs(3) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(10));
    }
    if foreground != unsafe { GetForegroundWindow() } {
        return Ok(());
    }
    let keys = target.keys();
    let event = |&key: &u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                dwFlags: (if up { KEYEVENTF_KEYUP } else { 0 })
                    | (if extended(key) {
                        KEYEVENTF_EXTENDEDKEY
                    } else {
                        0
                    }),
                ..Default::default()
            },
        },
    };
    let events: Vec<_> = keys
        .iter()
        .map(|k| event(k, false))
        .chain(keys.iter().rev().map(|k| event(k, true)))
        .collect();
    let dispatch = |input: &[INPUT]| unsafe {
        SendInput(
            input.len() as u32,
            input.as_ptr(),
            size_of::<INPUT>() as i32,
        ) as usize
    };
    let sent = dispatch(&events);
    if sent != events.len() {
        if sent > 0 {
            dispatch(&events[sent.max(keys.len())..]);
        }
        return Err("快捷键未能发送，请检查当前窗口权限".into());
    }
    Ok(())
}

const RESTORE_RULES: u32 = WM_APP + 1;

// Register persisted rules only after the local plugin has passed verification.
// No new mappings are accepted through this command.
#[tauri::command]
pub fn activate_shortcuts(state: State<'_, Shortcuts>, enabled: bool) -> Result<(), String> {
    if unsafe { PostThreadMessageW(state.thread_id, RESTORE_RULES, enabled as usize, 0) } == 0 {
        return Err("快捷键服务不可用".into());
    }
    Ok(())
}

fn run(app: AppHandle, path: PathBuf, ready: mpsc::SyncSender<()>) {
    let mut msg = MSG::default();
    unsafe {
        PeekMessageW(&mut msg, null_mut(), 0, 0, PM_NOREMOVE);
    }
    let mut active = Bindings::new();
    let mut errors = Vec::new();
    let rules = load(&path).unwrap_or_else(|err| {
        errors.push(err);
        defaults()
    });
    app.manage(Shortcuts {
        thread_id: unsafe { GetCurrentThreadId() },
        pending: Mutex::new(None),
        current: Mutex::new(Settings {
            rules,
            error: errors.join("；"),
        }),
        recording: Mutex::new(None),
    });
    let state = app.state::<Shortcuts>();
    let _ = ready.send(());
    while unsafe { GetMessageW(&mut msg, null_mut(), 0, 0) } > 0 {
        match msg.message {
            RESTORE_RULES => {
                for &key in active.keys() {
                    let _ = register(key, false);
                }
                active.clear();
                if msg.wParam != 0 {
                    let mut settings = state.current.lock().unwrap();
                    let mut failures = Vec::new();
                    for rule in settings.rules.iter_mut().filter(|r| r.enabled) {
                        let (source, target) = validate(std::slice::from_ref(rule))
                            .unwrap()
                            .into_iter()
                            .next()
                            .unwrap();
                        match register(source, true) {
                            Ok(()) => {
                                active.insert(source, target);
                            }
                            Err(e) => {
                                rule.enabled = false;
                                failures.push(e);
                            }
                        }
                    }

                    if !failures.is_empty() {
                        settings.error = failures.join("；");
                    }
                }
            }
            WM_APP => {
                let mut pending = state.pending.lock().unwrap();
                if let Some(change) = pending.take() {
                    let rules = change.rules;
                    let result = (|| {
                        let next = validate(&rules)?;
                        if !confirm(&rules) {
                            return Err("已取消，原配置保持不变".into());
                        }
                        transition(&active, &next, register, || persist(&path, &rules))?;
                        active = next;
                        *state.current.lock().unwrap() = Settings {
                            rules,
                            error: String::new(),
                        };
                        Ok(())
                    })();
                    let _ = change.reply.try_send(result);
                }
            }
            WM_HOTKEY => {
                if let Some((&source, &target)) =
                    active.iter().find(|(k, _)| k.id() == msg.wParam as i32)
                {
                    if !recorded(&app, &state, source)
                        && let Err(error) = send(source, target)
                    {
                        state.current.lock().unwrap().error = error;
                    }
                }
            }
            _ => {}
        }
    }
    for &key in active.keys() {
        let _ = register(key, false);
    }
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let path = app.path().app_local_data_dir()?.join("shortcuts.json");
    let (tx, rx) = mpsc::sync_channel(1);
    let app = app.clone();
    thread::Builder::new()
        .name("shortcuts".into())
        .spawn(move || run(app, path, tx))?;
    rx.recv()?;
    Ok(())
}
