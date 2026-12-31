//! Tray (menu bar on macOS) residency and launch at login
//! (openspec/changes/tray-autostart).
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

/// Registered with the login item, so a start at login keeps the window hidden.
pub const AUTOSTART_ARG: &str = "--autostart";

/// Local preferences kept in `desktop.json`. Launch at login is read from the
/// system each time and not stored here.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Prefs {
    /// Hide the main window to the tray instead of quitting when it closes.
    pub tray: bool,
}

impl Default for Prefs {
    // Some Linux desktops show no tray, where a hidden window would vanish.
    fn default() -> Self {
        Prefs {
            tray: !cfg!(target_os = "linux"),
        }
    }
}

impl Prefs {
    pub fn load(path: &Path) -> Self {
        fs::read(path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        let tmp = path.with_extension("tmp");
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(&tmp, serde_json::to_vec(self)?)?;
        fs::rename(&tmp, path)
    }
}

/// Whether the system started the client at login.
pub fn launched_at_login<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .any(|a| a.as_ref() == AUTOSTART_ARG)
}

/// Whether the interface is in English. The page tells with the tray menu,
/// and the shell's own menus and dialogs follow it.
static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}

/// Picks a text of the shell in the interface language.
pub fn text(zh: &'static str, en: &'static str) -> &'static str {
    if english() {
        en
    } else {
        zh
    }
}

/// What the settings page shows and saves.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Desktop {
    pub autostart: bool,
    pub tray: bool,
}

/// A plugin listed in the tray menu: its page id and name
/// (openspec/changes/tray-plugin-menu).
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct TrayPlugin {
    pub id: String,
    pub name: String,
    /// The icon as the opacity of each pixel of a square, row by row. The
    /// system or the shell picks the color.
    #[serde(default)]
    pub icon: Vec<u8>,
}

/// Turns the opacities of a square icon into a picture in one shade of gray.
/// Returns its pixels and its side, or none for anything but a small square.
pub fn tinted(alpha: &[u8], shade: u8) -> Option<(Vec<u8>, u32)> {
    let side = (16..=64).find(|s| s * s == alpha.len())?;
    let pixels = alpha.iter().flat_map(|a| [shade, shade, shade, *a]);
    Some((pixels.collect(), side as u32))
}

pub const MAX_TRAY_PLUGINS: usize = 30;

/// Keeps plugin pages only, once each, in the given order. The prefix also
/// keeps them apart from the menu's own items.
pub fn tray_entries(items: Vec<TrayPlugin>) -> Vec<TrayPlugin> {
    let mut seen = std::collections::HashSet::new();
    items
        .into_iter()
        .filter_map(|p| {
            let name = p.name.trim();
            let valid = p.id.len() > "plugin:".len() && p.id.starts_with("plugin:");
            (valid && !name.is_empty() && seen.insert(p.id.clone())).then(|| TrayPlugin {
                id: p.id,
                name: name.to_string(),
                icon: p.icon,
            })
        })
        .take(MAX_TRAY_PLUGINS)
        .collect()
}

pub struct Background {
    path: Option<PathBuf>,
    prefs: Mutex<Prefs>,
}

impl Background {
    pub fn tray(&self) -> bool {
        self.prefs.lock().map(|p| p.tray).unwrap_or(false)
    }
}

#[cfg(desktop)]
pub use desktop::*;

#[cfg(desktop)]
mod desktop {
    use super::*;
    #[cfg(not(target_os = "macos"))]
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
    use tauri::{
        AppHandle, Emitter, Manager, WebviewWindow, WindowEvent,
        image::Image,
        menu::{IconMenuItem, Menu, PredefinedMenuItem},
        tray::TrayIconBuilder,
    };
    use tauri_plugin_autostart::ManagerExt;

    /// Loads the preferences and creates the tray icon. Returns whether the
    /// main window should stay hidden at start.
    pub fn setup(app: &AppHandle) -> tauri::Result<bool> {
        let path = app
            .path()
            .app_local_data_dir()
            .ok()
            .map(|dir| dir.join("desktop.json"));
        let prefs = path.as_deref().map(Prefs::load).unwrap_or_default();
        app.manage(Background {
            path,
            prefs: Mutex::new(prefs),
        });
        let menu = tray_menu(app, &[])?;
        let tray = TrayIconBuilder::with_id("main")
            .tooltip("AnyPath")
            .menu(&menu)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "open" => show(app),
                "quit" => app.exit(0),
                page if page.starts_with("plugin:") => {
                    show(app);
                    let _ = app.emit_to("main", "tray-open", page);
                }
                _ => {}
            });
        // A monochrome template adapts to light and dark menu bars; a click
        // opens the menu as with other menu bar items.
        #[cfg(target_os = "macos")]
        let tray = tray.icon_templated(tauri::include_image!("brand/tray-template.png"));
        // Elsewhere a left click opens the window and a right click the menu.
        #[cfg(not(target_os = "macos"))]
        let tray = {
            let tray = tray
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show(tray.app_handle());
                    }
                });
            match app.default_window_icon() {
                Some(icon) => tray.icon(icon.clone()),
                None => tray,
            }
        };
        if let Err(e) = tray.build(app) {
            // Without a tray, closing must quit or the window could not return.
            log::warn!("无法创建托盘图标：{e}");
            if let Ok(mut p) = app.state::<Background>().prefs.lock() {
                p.tray = false;
            }
        }
        let hidden = launched_at_login(std::env::args()) && app.state::<Background>().tray();
        #[cfg(target_os = "macos")]
        if hidden {
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
        }
        Ok(hidden)
    }

    /// A menu item with its icon, given as opacities.
    fn item(
        app: &AppHandle,
        id: &str,
        name: &str,
        icon: &[u8],
    ) -> tauri::Result<IconMenuItem<tauri::Wry>> {
        // Readable on light and dark menus alike. macOS draws the icon in the
        // color of the text and only looks at the opacity.
        let icon = tinted(icon, 0x80).map(|(rgba, side)| Image::new_owned(rgba, side, side));
        #[cfg(target_os = "macos")]
        {
            let item = IconMenuItem::with_id(app, id, name, true, None, None::<&str>)?;
            item.set_icon_templated(icon)?;
            Ok(item)
        }
        #[cfg(not(target_os = "macos"))]
        IconMenuItem::with_id(app, id, name, true, icon, None::<&str>)
    }

    fn opacities(image: Image<'_>) -> Vec<u8> {
        image.rgba().chunks_exact(4).map(|p| p[3]).collect()
    }

    /// Plugins of the open space, then opening and quitting the client.
    fn tray_menu(app: &AppHandle, plugins: &[TrayPlugin]) -> tauri::Result<Menu<tauri::Wry>> {
        let menu = Menu::new(app)?;
        for p in plugins {
            menu.append(&item(app, &p.id, &p.name, &p.icon)?)?;
        }
        if !plugins.is_empty() {
            menu.append(&PredefinedMenuItem::separator(app)?)?;
        }
        // Windows shows menu icons at 16 pixels and shrinks larger ones badly.
        #[cfg(windows)]
        let (open_icon, quit_icon) = (
            tauri::include_image!("brand/menu-open-16.png"),
            tauri::include_image!("brand/menu-quit-16.png"),
        );
        #[cfg(not(windows))]
        let (open_icon, quit_icon) = (
            tauri::include_image!("brand/menu-open-36.png"),
            tauri::include_image!("brand/menu-quit-36.png"),
        );
        let open = text("打开 AnyPath", "Open AnyPath");
        menu.append(&item(app, "open", open, &opacities(open_icon))?)?;
        let quit = text("退出 AnyPath", "Quit AnyPath");
        menu.append(&item(app, "quit", quit, &opacities(quit_icon))?)?;
        Ok(menu)
    }

    /// The page lists the plugins its sidebar shows; without a tray there is
    /// nothing to update.
    #[tauri::command]
    pub fn tray_plugins(
        app: AppHandle,
        plugins: Vec<TrayPlugin>,
        english: bool,
    ) -> Result<(), String> {
        ENGLISH.store(english, Ordering::Relaxed);
        let Some(tray) = app.tray_by_id("main") else {
            return Ok(());
        };
        let menu = tray_menu(&app, &tray_entries(plugins)).map_err(|e| e.to_string())?;
        tray.set_menu(Some(menu)).map_err(|e| e.to_string())
    }

    /// Shows, restores and focuses the main window.
    pub fn show(app: &AppHandle) {
        #[cfg(target_os = "macos")]
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        if let Some(win) = app.get_webview_window("main") {
            crate::window_state::reveal(app, &win);
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }

    fn hide(win: &WebviewWindow) {
        let _ = win.hide();
        #[cfg(target_os = "macos")]
        let _ = win
            .app_handle()
            .set_activation_policy(tauri::ActivationPolicy::Accessory);
    }

    /// Keeps the client running in the tray when the main window closes.
    pub fn window_event(win: &tauri::Window, event: &WindowEvent) {
        let WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        if win.label() != "main" {
            return;
        }
        let app = win.app_handle();
        if !app.try_state::<Background>().is_some_and(|b| b.tray()) {
            return;
        }
        if let Some(main) = app.get_webview_window("main") {
            api.prevent_close();
            hide(&main);
        }
    }

    fn current(app: &AppHandle, state: &Background) -> Desktop {
        Desktop {
            autostart: app.autolaunch().is_enabled().unwrap_or(false),
            tray: state.tray(),
        }
    }

    #[tauri::command]
    pub fn read_desktop(app: AppHandle, state: tauri::State<'_, Background>) -> Desktop {
        current(&app, &state)
    }

    #[tauri::command]
    pub async fn save_desktop(
        app: AppHandle,
        state: tauri::State<'_, Background>,
        settings: Desktop,
    ) -> Result<Desktop, String> {
        let launch = app.autolaunch();
        if launch.is_enabled().unwrap_or(false) != settings.autostart {
            let result = if settings.autostart {
                launch.enable()
            } else {
                launch.disable()
            };
            result.map_err(|e| format!("无法更改开机启动：{e}"))?;
        }
        if settings.tray != state.tray() {
            if settings.tray && app.tray_by_id("main").is_none() {
                return Err("系统托盘不可用".into());
            }
            let prefs = Prefs {
                tray: settings.tray,
            };
            if let Some(path) = &state.path {
                prefs.save(path).map_err(|_| "保存设置失败".to_string())?;
            }
            *state.prefs.lock().map_err(|_| "保存设置失败")? = prefs;
        }
        Ok(current(&app, &state))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d =
            std::env::temp_dir().join(format!("anypath-background-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn texts_follow_the_interface() {
        assert_eq!(text("打开", "Open"), "打开");
        ENGLISH.store(true, Ordering::Relaxed);
        assert_eq!(text("打开", "Open"), "Open");
        ENGLISH.store(false, Ordering::Relaxed);
    }

    #[test]
    fn missing_file_uses_platform_default() {
        let p = Prefs::load(&dir("missing").join("desktop.json"));
        assert_eq!(p.tray, !cfg!(target_os = "linux"));
    }

    #[test]
    fn damaged_file_falls_back_to_default() {
        let d = dir("damaged");
        fs::create_dir_all(&d).unwrap();
        let path = d.join("desktop.json");
        fs::write(&path, b"{tray:").unwrap();
        assert_eq!(Prefs::load(&path), Prefs::default());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn saved_preference_reads_back() {
        let d = dir("saved");
        let path = d.join("nested").join("desktop.json");
        for tray in [true, false] {
            Prefs { tray }.save(&path).unwrap();
            assert_eq!(Prefs::load(&path).tray, tray);
        }
        assert!(!path.with_extension("tmp").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn recognizes_start_at_login() {
        assert!(launched_at_login(["AnyPath", "--autostart"]));
        assert!(!launched_at_login(["AnyPath"]));
        assert!(!launched_at_login(["--autostart"]));
        assert!(!launched_at_login(["AnyPath", "anypath://join?x=1"]));
    }

    fn item(id: &str, name: &str) -> TrayPlugin {
        TrayPlugin {
            id: id.into(),
            name: name.into(),
            icon: Vec::new(),
        }
    }

    #[test]
    fn icons_are_small_squares() {
        let (pixels, side) = tinted(&[7; 256], 0x80).unwrap();
        assert_eq!((side, pixels.len()), (16, 1024));
        assert_eq!(pixels[..4], [0x80, 0x80, 0x80, 7]);
        for wrong in [0, 1, 255, 257, 65 * 65] {
            assert!(tinted(&vec![0; wrong], 0).is_none(), "{wrong}");
        }
        let kept = tray_entries(vec![TrayPlugin {
            icon: vec![1; 256],
            ..item("plugin:a", "文件")
        }]);
        assert_eq!(kept[0].icon.len(), 256);
    }

    #[test]
    fn tray_plugins_keep_valid_entries_in_order() {
        let got = tray_entries(vec![
            item("plugin:b", " 番茄钟 "),
            item("open", "伪造"),
            item("plugin:a", "文件"),
            item("plugin:b", "重复"),
            item("plugin:c", "  "),
            item("plugin:", "空"),
        ]);
        assert_eq!(got, vec![item("plugin:b", "番茄钟"), item("plugin:a", "文件")]);
    }

    #[test]
    fn tray_plugins_are_capped() {
        let many = (0..40).map(|i| item(&format!("plugin:{i}"), "x")).collect();
        let got = tray_entries(many);
        assert_eq!(got.len(), MAX_TRAY_PLUGINS);
        assert_eq!(got[0].id, "plugin:0");
    }
}
