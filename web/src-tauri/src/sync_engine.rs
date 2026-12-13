use anypath_plugin_runtime::{Action, Engine};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager};

struct Host {
    engine: Mutex<Engine>,
    closing: Arc<AtomicBool>,
}

pub fn setup(app: &AppHandle) {
    if let Ok(dir) = app.path().app_local_data_dir() {
        let engine = Engine::new(&dir);
        #[cfg(windows)]
        let engine = {
            let proxy = &app.state::<crate::proxy::Network>().proxy;
            let mut engine = engine;
            if proxy.enabled {
                engine.proxy = Some(proxy.address.clone())
            }
            engine
        };
        app.manage(Host {
            closing: engine.closing.clone(),
            engine: Mutex::new(engine),
        });
    }
}

#[tauri::command]
pub async fn sync_engine(
    app: AppHandle,
    action: Action,
) -> Result<serde_json::Value, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let host = app.try_state::<Host>().ok_or("无法读取应用目录")?;
        let mut engine = host
            .engine
            .lock()
            .map_err(|_| "同步服务异常，请重启客户端")?;
        if host.closing.load(Ordering::Acquire) {
            return Err("客户端正在退出");
        }
        engine.run(action)
    })
    .await
    .map_err(|_| "同步操作失败")?
}

// Updater may terminate directly. Blocking HTTP must run outside the async executor.
pub fn shutdown(app: &AppHandle) {
    if let Some(host) = app.try_state::<Host>() {
        host.closing.store(true, Ordering::Release);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                if let Ok(mut engine) = host.engine.lock() {
                    let _ = engine.stop();
                }
            });
        });
    }
}

#[cfg(windows)]
pub fn cancel_shutdown(app: &AppHandle) {
    if let Some(host) = app.try_state::<Host>() {
        host.closing.store(false, Ordering::Release);
    }
}
