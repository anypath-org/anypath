//! Global hotkeys of web plugins (openspec/changes/pomodoro-plugin,
//! plugin-hotkeys). The page decides which key belongs to which plugin
//! action; this registers them with the system and reports presses. A plugin
//! learns only the action name, never what was typed.
use std::collections::HashMap;

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct Binding {
    pub plugin: String,
    pub action: String,
    pub key: String,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Outcome {
    pub plugin: String,
    pub action: String,
    /// ok, busy (taken by the system, another program or plugin), invalid,
    /// or unsupported (Wayland).
    pub state: &'static str,
}
impl Outcome {
    fn of(b: &Binding, state: &'static str) -> Self {
        Self {
            plugin: b.plugin.clone(),
            action: b.action.clone(),
            state,
        }
    }
}

/// A parsed key. `Mod` is Command on macOS and Control elsewhere; `Ctrl` is
/// always Control.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Chord {
    pub control: bool,
    pub alt: bool,
    pub shift: bool,
    pub command: bool,
    /// A W3C key code: KeyA–KeyZ, Digit0–Digit9, F1–F12.
    pub code: String,
}
impl Chord {
    /// One spelling per chord, so the same key written two ways is one key.
    pub fn canonical(&self) -> String {
        let mut s = String::new();
        for (on, name) in [
            (self.control, "Control+"),
            (self.alt, "Alt+"),
            (self.shift, "Shift+"),
            (self.command, "Super+"),
        ] {
            if on {
                s.push_str(name)
            }
        }
        s + &self.code
    }
}

pub fn parse(key: &str, mac: bool) -> Option<Chord> {
    if key.len() > 40 {
        return None;
    }
    let mut parts: Vec<&str> = key.split('+').collect();
    let last = parts.pop()?;
    let code = match last.as_bytes() {
        [c @ b'A'..=b'Z'] => format!("Key{}", *c as char),
        [c @ b'0'..=b'9'] => format!("Digit{}", *c as char),
        [b'F', rest @ ..] => match std::str::from_utf8(rest).ok()?.parse::<u8>() {
            Ok(n @ 1..=12) if !rest.starts_with(b"0") => format!("F{n}"),
            _ => return None,
        },
        _ => return None,
    };
    let mut c = Chord {
        control: false,
        alt: false,
        shift: false,
        command: false,
        code,
    };
    let mut seen = Vec::new();
    for p in parts {
        if seen.contains(&p) {
            return None;
        }
        seen.push(p);
        match p {
            "Ctrl" => c.control = true,
            "Alt" => c.alt = true,
            "Shift" => c.shift = true,
            "Mod" if mac => c.command = true,
            "Mod" => c.control = true,
            _ => return None,
        }
    }
    // A plugin cannot take plain typing.
    if !(c.control || c.alt || c.command) {
        return None;
    }
    Some(c)
}

/// Wayland sessions offer no way to register global keys; under XWayland an
/// X11 grab works only while an X11 window has focus.
pub fn wayland(var: impl Fn(&str) -> Option<String>) -> bool {
    var("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
        || var("XDG_SESSION_TYPE").is_some_and(|v| v.eq_ignore_ascii_case("wayland"))
}

/// What to change to get from `current` (canonical key → plugin and action)
/// to `desired`: keys to unregister, bindings to register, and outcomes
/// already known (invalid keys, a key wanted twice, keys kept as they are).
pub struct Plan {
    pub remove: Vec<String>,
    pub add: Vec<(Chord, Binding)>,
    pub known: Vec<Outcome>,
}
pub fn plan(current: &HashMap<String, (String, String)>, desired: &[Binding], mac: bool) -> Plan {
    let mut wanted: HashMap<String, &Binding> = HashMap::new();
    let mut known = Vec::new();
    let mut add = Vec::new();
    for b in desired {
        let Some(chord) = parse(&b.key, mac) else {
            known.push(Outcome::of(b, "invalid"));
            continue;
        };
        let k = chord.canonical();
        if wanted.contains_key(&k) {
            known.push(Outcome::of(b, "busy"));
            continue;
        }
        wanted.insert(k.clone(), b);
        match current.get(&k) {
            Some((p, a)) if *p == b.plugin && *a == b.action => known.push(Outcome::of(b, "ok")),
            _ => add.push((chord, b.clone())),
        }
    }
    let remove = current
        .iter()
        .filter(|(k, (p, a))| {
            !wanted
                .get(*k)
                .is_some_and(|b| b.plugin == *p && b.action == *a)
        })
        .map(|(k, _)| k.clone())
        .collect();
    Plan { remove, add, known }
}

#[cfg(desktop)]
pub use host::*;
#[cfg(desktop)]
mod host {
    use super::*;
    use std::{str::FromStr, sync::Mutex};
    use tauri::{AppHandle, Emitter, Runtime, State};
    use tauri_plugin_global_shortcut::{
        Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
    };

    /// Registered keys: canonical key → shortcut, plugin and action.
    #[derive(Default)]
    pub struct Hotkeys(Mutex<HashMap<String, (Shortcut, String, String)>>);

    fn shortcut(c: &Chord) -> Option<Shortcut> {
        let mut m = Modifiers::empty();
        for (on, flag) in [
            (c.control, Modifiers::CONTROL),
            (c.alt, Modifiers::ALT),
            (c.shift, Modifiers::SHIFT),
            (c.command, Modifiers::SUPER),
        ] {
            if on {
                m |= flag
            }
        }
        Some(Shortcut::new(Some(m), Code::from_str(&c.code).ok()?))
    }

    #[derive(Clone, serde::Serialize)]
    struct Pressed {
        plugin: String,
        action: String,
    }

    pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, pressed, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                let state = tauri::Manager::state::<Hotkeys>(app);
                let found = state
                    .0
                    .lock()
                    .unwrap()
                    .values()
                    .find(|(s, _, _)| s.id() == pressed.id())
                    .map(|(_, p, a)| Pressed {
                        plugin: p.clone(),
                        action: a.clone(),
                    });
                if let Some(p) = found {
                    let _ = app.emit_to("main", "plugin-hotkey", p);
                }
            })
            .build()
    }

    /// Replaces the registered keys with `list` and reports each binding.
    #[tauri::command]
    pub fn hotkeys_set(app: AppHandle, state: State<'_, Hotkeys>, list: Vec<Binding>) -> Vec<Outcome> {
        let mut current = state.0.lock().unwrap();
        let unsupported = cfg!(target_os = "linux") && wayland(|k| std::env::var(k).ok());
        let mac = cfg!(target_os = "macos");
        let owners = current
            .iter()
            .map(|(k, (_, p, a))| (k.clone(), (p.clone(), a.clone())))
            .collect();
        let plan = if unsupported {
            plan(&owners, &[], mac)
        } else {
            plan(&owners, &list, mac)
        };
        let keys = app.global_shortcut();
        for k in plan.remove {
            if let Some((s, _, _)) = current.remove(&k) {
                let _ = keys.unregister(s);
            }
        }
        if unsupported {
            return list.iter().map(|b| Outcome::of(b, "unsupported")).collect();
        }
        let mut out = plan.known;
        for (chord, b) in plan.add {
            let Some(s) = shortcut(&chord) else {
                out.push(Outcome::of(&b, "invalid"));
                continue;
            };
            if keys.register(s).is_ok() {
                current.insert(chord.canonical(), (s, b.plugin.clone(), b.action.clone()));
                out.push(Outcome::of(&b, "ok"));
            } else {
                out.push(Outcome::of(&b, "busy"));
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn b(plugin: &str, action: &str, key: &str) -> Binding {
        Binding {
            plugin: plugin.into(),
            action: action.into(),
            key: key.into(),
        }
    }

    #[test]
    fn parses_keys_per_platform() {
        assert_eq!(parse("Ctrl+Alt+P", false).unwrap().canonical(), "Control+Alt+KeyP");
        assert_eq!(parse("Ctrl+Alt+P", true).unwrap().canonical(), "Control+Alt+KeyP");
        assert_eq!(parse("Mod+Shift+9", false).unwrap().canonical(), "Control+Shift+Digit9");
        assert_eq!(parse("Mod+Shift+9", true).unwrap().canonical(), "Shift+Super+Digit9");
        assert_eq!(parse("Alt+F12", false).unwrap().canonical(), "Alt+F12");
        assert_eq!(parse("Alt+Ctrl+P", false), parse("Ctrl+Alt+P", false));
        for bad in [
            "P", "Shift+P", "Ctrl+Alt", "Ctrl+Alt+PP", "Ctrl+Ctrl+P", "Win+P", "Ctrl+F13", "Ctrl+F0",
            "Ctrl+F01", "ctrl+alt+p", "Ctrl+p", "Ctrl++", "", "Ctrl+Alt+P+Q",
        ] {
            assert_eq!(parse(bad, false), None, "{bad}");
        }
    }

    #[test]
    fn detects_wayland() {
        let env = |pairs: &'static [(&'static str, &'static str)]| {
            move |k: &str| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
        };
        assert!(wayland(env(&[("WAYLAND_DISPLAY", "wayland-0")])));
        assert!(wayland(env(&[("XDG_SESSION_TYPE", "wayland"), ("DISPLAY", ":0")])));
        assert!(!wayland(env(&[("XDG_SESSION_TYPE", "x11"), ("DISPLAY", ":0")])));
        assert!(!wayland(env(&[("WAYLAND_DISPLAY", "")])));
        assert!(!wayland(env(&[])));
    }

    #[test]
    fn plans_the_difference() {
        let mut current = HashMap::new();
        current.insert("Control+Alt+KeyP".to_string(), ("timer".to_string(), "toggle".to_string()));
        current.insert("Control+Alt+KeyO".to_string(), ("timer".to_string(), "skip".to_string()));
        // toggle stays, skip moves to another key, a new plugin wants toggle's key.
        let p = plan(
            &current,
            &[
                b("timer", "toggle", "Ctrl+Alt+P"),
                b("timer", "skip", "Ctrl+Shift+9"),
                b("other", "go", "Alt+Ctrl+P"),
                b("other", "bad", "P"),
            ],
            false,
        );
        assert_eq!(p.remove, vec!["Control+Alt+KeyO".to_string()]);
        assert_eq!(p.add.len(), 1);
        assert_eq!(p.add[0].1, b("timer", "skip", "Ctrl+Shift+9"));
        assert_eq!(
            p.known,
            vec![
                Outcome::of(&b("timer", "toggle", ""), "ok"),
                Outcome::of(&b("other", "go", ""), "busy"),
                Outcome::of(&b("other", "bad", ""), "invalid"),
            ]
        );
        // A key handed to another action is unregistered and registered again.
        let p = plan(&current, &[b("timer", "skip", "Ctrl+Alt+P")], false);
        let mut removed = p.remove.clone();
        removed.sort();
        assert_eq!(removed, vec!["Control+Alt+KeyO".to_string(), "Control+Alt+KeyP".to_string()]);
        assert_eq!(p.add.len(), 1);
        // An empty list removes everything.
        assert_eq!(plan(&current, &[], false).remove.len(), 2);
    }
}
