//! Secrets of plugins (openspec/changes/sync-key): the page's host calls
//! these for the plugin it runs. Plugins reach none of it directly.
use crate::node::blocking;
#[cfg(any(windows, target_os = "macos"))]
use anypath_vault::SystemKey;
use anypath_vault::{DeviceKey, Fresh, Opened, Vault};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
pub struct State(Mutex<Option<Arc<Vault>>>);

/// A file holding the key wrapped by one that never leaves the Android
/// Keystore.
#[cfg(target_os = "android")]
struct SystemKey(AppHandle, std::path::PathBuf);
#[cfg(target_os = "android")]
impl DeviceKey for SystemKey {
    fn read(&self) -> Result<Option<[u8; 32]>> {
        let wrapped = match std::fs::read_to_string(&self.1) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("无法读取系统安全存储，请解锁后重试".into()),
        };
        self.0
            .state::<tauri_plugin_anypath_installer::Installer<tauri::Wry>>()
            .unwrap_key(&wrapped)
    }
    fn write(&self, key: &[u8; 32]) -> Result<()> {
        let wrapped = self
            .0
            .state::<tauri_plugin_anypath_installer::Installer<tauri::Wry>>()
            .wrap_key(key)?;
        std::fs::create_dir_all(self.1.parent().unwrap())
            .and_then(|_| std::fs::write(&self.1, wrapped))
            .map_err(|_| "无法把密钥存进系统安全存储".into())
    }
}

fn vault(app: &AppHandle) -> Result<Arc<Vault>> {
    let state = app.state::<State>();
    let mut open = state.0.lock().unwrap();
    if let Some(v) = &*open {
        return Ok(v.clone());
    }
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "无法读取本机加密数据")?
        .join("vault");
    #[cfg(any(windows, target_os = "macos"))]
    let key = SystemKey::default();
    #[cfg(target_os = "android")]
    let key = SystemKey(app.clone(), dir.join("device.key"));
    #[cfg(not(any(windows, target_os = "macos", target_os = "android")))]
    let key = anypath_vault::FileKey(dir.join("device.key"));
    let v = Arc::new(Vault::new(dir, Box::new(key) as Box<dyn DeviceKey>));
    *open = Some(v.clone());
    Ok(v)
}
// Files and the system's store may take a moment: never on the main thread.
async fn with<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&Vault) -> Result<T> + Send + 'static,
) -> Result<T> {
    blocking(move || f(&*vault(&app)?)).await
}

#[tauri::command]
pub async fn vault_get(app: AppHandle, scope: String, plugin: String) -> Result<Option<String>> {
    with(app, move |v| v.get(&scope, &plugin)).await
}
#[tauri::command]
pub async fn vault_set(app: AppHandle, scope: String, plugin: String, text: String) -> Result<()> {
    with(app, move |v| v.set(&scope, &plugin, &text)).await
}
/// Drops what a plugin keeps or, without one, all of the account.
#[tauri::command]
pub async fn vault_forget(app: AppHandle, scope: String, plugin: Option<String>) -> Result<()> {
    with(app, move |v| v.forget(&scope, plugin.as_deref())).await
}
#[tauri::command]
pub async fn vault_has(app: AppHandle, scope: String, plugin: String) -> Result<bool> {
    with(app, move |v| Ok(v.has(&scope, &plugin))).await
}
#[tauri::command]
pub async fn vault_seal(
    app: AppHandle,
    scope: String,
    plugin: String,
    text: String,
) -> Result<String> {
    with(app, move |v| v.seal(&scope, &plugin, &text)).await
}
#[tauri::command]
pub async fn vault_open(
    app: AppHandle,
    scope: String,
    plugin: String,
    sealed: String,
) -> Result<Option<Opened>> {
    with(app, move |v| v.open(&scope, &plugin, &sealed)).await
}
#[tauri::command]
pub async fn vault_sync_key(app: AppHandle, scope: String) -> Result<Option<String>> {
    with(app, move |v| v.sync_key(&scope)).await
}
/// A new key and its mark. Nothing is kept until `vault_use_key`.
#[tauri::command]
pub async fn vault_fresh_key() -> Result<Fresh> {
    anypath_vault::fresh()
}
#[tauri::command]
pub async fn vault_use_key(app: AppHandle, scope: String, key: String) -> Result<()> {
    with(app, move |v| v.use_key(&scope, &key)).await
}
#[tauri::command]
pub async fn vault_follows(app: AppHandle, scope: String, mark: String) -> Result<bool> {
    with(app, move |v| v.follows(&scope, &mark)).await
}
#[tauri::command]
pub async fn vault_key_matches(key: String, mark: String) -> Result<bool> {
    anypath_vault::matches(&key, &mark)
}
/// Saves a plugin's text encrypted under the password, where the user
/// chooses (desktop) or in the system downloads folder (Android). Returns
/// the file name, or null when cancelled.
#[tauri::command]
pub async fn vault_backup(
    app: AppHandle,
    plugin: String,
    text: String,
    password: String,
    name: String,
) -> Result<Option<String>> {
    let file = blocking(move || anypath_vault::backup(&plugin, &text, &password)).await?;
    let name: String = name
        .chars()
        .filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c))
        .take(100)
        .collect();
    #[cfg(desktop)]
    {
        let Some(target) = crate::node::file_dialog(&app)
            .set_title(crate::background::text("保存备份", "Save backup"))
            .set_file_name(&name)
            .save_file()
            .await
        else {
            return Ok(None);
        };
        std::fs::write(target.path(), file).map_err(|_| "无法写入所选位置")?;
        Ok(Some(target.file_name()))
    }
    #[cfg(target_os = "android")]
    blocking(move || {
        let part = crate::node::staging(&app, 0)?;
        let saved = std::fs::write(&part, file)
            .map_err(|_| "无法写入缓存".to_string())
            .and_then(|_| {
                app.state::<tauri_plugin_anypath_installer::Installer<tauri::Wry>>()
                    .export(&part, &name)
            });
        let _ = std::fs::remove_file(&part);
        saved.map(Some)
    })
    .await
}
#[tauri::command]
pub async fn vault_restore(plugin: String, file: String, password: String) -> Result<String> {
    blocking(move || anypath_vault::restore(&plugin, &file, &password)).await
}
