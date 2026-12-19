use anypath_window_state::{Placement, Rect, Screen};
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewWindow, WindowEvent,
};

struct Cache {
    path: PathBuf,
    last: Placement,
    dirty: bool,
}

struct Memory {
    cache: Arc<Mutex<Cache>>,
    changed: mpsc::SyncSender<()>,
}

fn persist(cache: &Mutex<Cache>) {
    let Ok(mut cache) = cache.lock() else { return };
    if cache.dirty {
        if cache.last.save(&cache.path).is_ok() {
            cache.dirty = false;
        } else {
            log::warn!("无法保存窗口布局");
        }
    }
}

fn sample(win: &WebviewWindow) -> Option<Placement> {
    if win.is_fullscreen().ok()? {
        return None;
    }
    #[cfg(windows)]
    let maximized = {
        use windows_sys::Win32::UI::WindowsAndMessaging::{IsIconic, IsZoomed};
        // WM_MOVE can precede the WM_SIZE that updates the runtime's cached flags.
        let hwnd = win.hwnd().ok()?.0;
        // SAFETY: both queries only read the live main window on its event thread.
        unsafe {
            if IsIconic(hwnd) != 0 {
                return None;
            }
            IsZoomed(hwnd) != 0
        }
    };
    #[cfg(not(windows))]
    let maximized = {
        if win.is_minimized().ok()? {
            return None;
        }
        win.is_maximized().ok()?
    };
    let size = win.inner_size().ok()?;
    // Some compositors allow resizing but do not expose global coordinates.
    let pos = win.outer_position().unwrap_or_default();
    Some(Placement {
        bounds: Rect {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
        },
        scale: win.scale_factor().ok()?,
        maximized,
    })
}

fn restore(win: &WebviewWindow, saved: Placement) -> Option<Placement> {
    let mut monitors = win.available_monitors().unwrap_or_default();
    if let Ok(Some(primary)) = win.primary_monitor() {
        monitors.insert(0, primary);
    }
    let screens: Vec<_> = monitors
        .iter()
        .map(|m| {
            let area = m.work_area();
            Screen {
                area: Rect {
                    x: area.position.x,
                    y: area.position.y,
                    width: area.size.width,
                    height: area.size.height,
                },
                scale: m.scale_factor(),
            }
        })
        .collect();
    let frame = win
        .outer_size()
        .ok()
        .zip(win.inner_size().ok())
        .map(|(outer, inner)| {
            (
                outer.width.saturating_sub(inner.width),
                outer.height.saturating_sub(inner.height),
            )
        })
        .unwrap_or_default();
    let fitted = saved.fit(&screens, frame)?;
    let b = fitted.bounds;
    let _ = win.set_position(PhysicalPosition::new(b.x, b.y));
    let _ = win.set_size(PhysicalSize::new(b.width, b.height));
    Some(fitted)
}

/// Restores the saved placement; `visible` is false for a start at login
/// that stays in the tray.
pub fn setup(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    let path = app
        .path()
        .app_local_data_dir()
        .ok()
        .map(|dir| dir.join("window-state.json"));
    let restored = path
        .as_deref()
        .and_then(Placement::load)
        .and_then(|p| restore(&win, p));
    let maximized = restored.is_some_and(|p| p.maximized);
    if visible {
        if maximized {
            let _ = win.maximize();
        }
        win.show()?;
    } else {
        // Maximizing shows a hidden window on Windows; wait for `reveal`.
        app.manage(Deferred(AtomicBool::new(maximized)));
    }
    let (Some(path), Some(last)) = (path, restored.or_else(|| sample(&win))) else {
        return Ok(());
    };
    let cache = Arc::new(Mutex::new(Cache {
        path,
        last,
        dirty: false,
    }));
    let (changed, rx) = mpsc::sync_channel(1);
    app.manage(Memory {
        cache: Arc::clone(&cache),
        changed,
    });
    // Keep a single pending write during continuous drags. Exit still flushes
    // synchronously even if the worker could not be started.
    let _ = std::thread::Builder::new()
        .name("window-state".into())
        .spawn(move || {
            while rx.recv().is_ok() {
                while rx.recv_timeout(Duration::from_millis(300)).is_ok() {}
                persist(&cache);
            }
        });
    Ok(())
}

fn capture(app: &AppHandle) {
    let Some(memory) = app.try_state::<Memory>() else {
        return;
    };
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let current = sample(&win);
    let Ok(mut cache) = memory.cache.lock() else {
        return;
    };
    let previous = cache.last;
    cache.last.observe(current);
    if cache.last != previous {
        cache.dirty = true;
        let _ = memory.changed.try_send(());
    }
}

/// A maximize held back while the window started hidden.
struct Deferred(AtomicBool);

/// Applies the held-back maximize before a hidden window first shows.
pub fn reveal(app: &AppHandle, win: &WebviewWindow) {
    if app
        .try_state::<Deferred>()
        .is_some_and(|d| d.0.swap(false, Ordering::Relaxed))
    {
        let _ = win.maximize();
    }
}

pub fn flush(app: &AppHandle) {
    if let Some(memory) = app.try_state::<Memory>() {
        persist(&memory.cache);
    }
}

pub fn event(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::WindowEvent { label, event, .. } if label == "main" => match event {
            WindowEvent::Resized(_)
            | WindowEvent::Moved(_)
            | WindowEvent::ScaleFactorChanged { .. } => capture(app),
            WindowEvent::CloseRequested { .. } => {
                capture(app);
                flush(app);
            }
            WindowEvent::Destroyed => flush(app),
            _ => {}
        },
        RunEvent::ExitRequested { .. } | RunEvent::Exit => flush(app),
        _ => {}
    }
}
