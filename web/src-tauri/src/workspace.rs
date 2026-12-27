pub use anypath_space::origin;
use anypath_space::{Reply, Result, Space, nonce};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State, ipc::Channel};

#[cfg(any(desktop, target_os = "android"))]
pub fn hash(text: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

struct Active {
    id: String,
    space: Arc<Space>,
}
#[derive(Default)]
struct Sessions {
    current: Option<Active>,
    saved: std::collections::HashMap<String, String>,
}
#[derive(Default)]
pub struct Workspaces(Mutex<Sessions>);
const STALE: &str = "工作空间已切换";
impl Workspaces {
    pub(crate) fn get(&self, id: &str) -> Result<Arc<Space>> {
        let state = self.0.lock().unwrap();
        Ok(state
            .current
            .as_ref()
            .filter(|s| s.id == id)
            .ok_or(STALE)?
            .space
            .clone())
    }
}
impl Active {
    fn stop(&self) {
        self.space.close();
    }
}
fn client(_app: &AppHandle, server: &str, cookie: Option<String>) -> Result<Arc<Space>> {
    #[cfg(desktop)]
    let network = tauri::Manager::state::<crate::proxy::Network>(_app);
    #[cfg(desktop)]
    let proxy = network
        .proxy
        .enabled
        .then_some(network.proxy.address.as_str());
    #[cfg(not(desktop))]
    let proxy = None;
    Space::new(server, proxy, cookie).map(Arc::new)
}

#[tauri::command]
pub async fn open_workspace(
    app: AppHandle,
    spaces: State<'_, Workspaces>,
    server: String,
) -> Result<String> {
    let server = origin(&server)?.origin().ascii_serialization();
    let id = nonce()?;
    let mut state = spaces.0.lock().unwrap();
    let cookie = state.saved.get(&server).cloned();
    let cookie = cookie.or_else(|| saved::read(&app, &server));
    let space = client(&app, &server, cookie)?;
    if let Some(old) = state.current.take() {
        old.stop()
    }
    state.current = Some(Active {
        id: id.clone(),
        space,
    });
    Ok(id)
}
/// Marks left by the isolation check of web view plugins
/// (web/src/platform/web/probe.ts).
#[derive(Default)]
pub struct Marks(Mutex<Vec<String>>);

/// Called from a sandboxed frame to learn whether it reaches native
/// commands. It must stay harmless: it only records the nonce.
#[tauri::command]
pub fn isolation_mark(marks: State<'_, Marks>, nonce: String) {
    if nonce.len() > 64 {
        return;
    }
    let mut seen = marks.0.lock().unwrap();
    if seen.len() >= 32 {
        seen.remove(0);
    }
    seen.push(nonce);
}

/// Whether `isolation_mark` ran for this nonce. Asked by the page itself.
#[tauri::command]
pub fn isolation_seen(marks: State<'_, Marks>, nonce: String) -> bool {
    let mut seen = marks.0.lock().unwrap();
    let before = seen.len();
    seen.retain(|n| n != &nonce);
    seen.len() != before
}

/// Identifies a space before it is opened. On macOS and Linux the page
/// cannot use the client proxy itself, so the host fetches the declaration.
#[tauri::command]
pub async fn probe_workspace(app: AppHandle, server: String) -> Result<String> {
    let server = origin(&server)?.origin().ascii_serialization();
    client(&app, &server, None)?.info().await
}
#[tauri::command]
pub async fn close_workspace(
    app: AppHandle,
    spaces: State<'_, Workspaces>,
    server: String,
    id: Option<String>,
    forget: Option<bool>,
) -> Result<()> {
    let server = origin(&server)?.origin().ascii_serialization();
    let mut state = spaces.0.lock().unwrap();
    if state
        .current
        .as_ref()
        .is_some_and(|s| s.space.server() == server && id.as_ref().is_none_or(|i| i == &s.id))
    {
        state.current.take().unwrap().stop()
    }
    if forget == Some(true) {
        state.saved.remove(&server);
        saved::write(&app, &server, None);
    }
    Ok(())
}

#[tauri::command]
pub async fn workspace_request(
    app: AppHandle,
    spaces: State<'_, Workspaces>,
    id: String,
    path: String,
    body: String,
    language: String,
) -> Result<Reply> {
    let space = spaces.get(&id)?;
    if matches!(path.as_str(), "login" | "account/register") && space.authenticated() {
        return Err("请先退出当前账号");
    }
    let result = space.request_in(&path, body, &language).await;
    let mut state = spaces.0.lock().unwrap();
    let active = state
        .current
        .as_ref()
        .filter(|s| s.id == id && Arc::ptr_eq(&space, &s.space))
        .ok_or(STALE)?;
    // Deleting the account ends the session like a logout.
    let rotate = path == "logout"
        || path == "account/delete" && result.as_ref().is_ok_and(|(r, _)| r.status == 204)
        || result.as_ref().is_ok_and(|(r, c)| {
            c.is_some() || (space.authenticated() && r.status == 401)
        });
    if rotate {
        let cookie = result.as_ref().ok().and_then(|(_, value)| value.clone());
        let server = space.server();
        let next = client(&app, server, cookie.clone())?;
        active.stop();
        state.current.as_mut().unwrap().space = next;
        saved::write(&app, server, cookie.as_deref());
        if let Some(c) = cookie {
            state.saved.insert(server.into(), c);
        } else {
            state.saved.remove(server);
        }
    }
    result.map(|(r, _)| r)
}
/// Synced plugin data of the current space (openspec/changes/pomodoro-plugin).
#[tauri::command]
pub async fn workspace_plugin_data(
    spaces: State<'_, Workspaces>,
    id: String,
    key: String,
    method: String,
    body: String,
) -> Result<Reply> {
    spaces.get(&id)?.plugin_data(&key, &method, body).await
}
#[tauri::command]
pub async fn workspace_events(
    spaces: State<'_, Workspaces>,
    id: String,
    events: Channel<String>,
) -> Result<()> {
    spaces
        .get(&id)?
        .events(|text| events.send(text.to_owned()).is_ok())
        .await
}
// Only the server-issued session is persisted: in the current user's credential
// store on Windows, elsewhere in a private file under the app data directory.
mod saved {
    use tauri::AppHandle;
    #[cfg(windows)]
    pub fn read(_app: &AppHandle, origin: &str) -> Option<String> {
        super::vault::read(origin)
    }
    #[cfg(windows)]
    pub fn write(_app: &AppHandle, origin: &str, value: Option<&str>) {
        super::vault::write(origin, value)
    }
    #[cfg(not(windows))]
    fn dir(app: &AppHandle) -> Option<std::path::PathBuf> {
        use tauri::Manager;
        Some(app.path().app_data_dir().ok()?.join("sessions"))
    }
    #[cfg(not(windows))]
    pub fn read(app: &AppHandle, origin: &str) -> Option<String> {
        anypath_space::store::read(&dir(app)?, origin)
    }
    #[cfg(not(windows))]
    pub fn write(app: &AppHandle, origin: &str, value: Option<&str>) {
        if let Some(d) = dir(app) {
            let _ = anypath_space::store::write(&d, origin, value);
        }
    }
}
#[cfg(windows)]
mod vault {
    use windows_sys::Win32::Security::Credentials::*;
    fn target(origin: &str) -> Vec<u16> {
        format!("AnyPath/space/{}", super::hash(origin))
            .encode_utf16()
            .chain([0])
            .collect()
    }
    pub fn read(origin: &str) -> Option<String> {
        let mut cred = std::ptr::null_mut();
        // SAFETY: CredReadW owns the returned buffer until CredFree. Copy before freeing it.
        unsafe {
            if CredReadW(target(origin).as_ptr(), CRED_TYPE_GENERIC, 0, &mut cred) == 0 {
                return None;
            }
            let size = (*cred).CredentialBlobSize as usize;
            let data = (*cred).CredentialBlob;
            let value = if !data.is_null() && (1..=1024).contains(&size) {
                String::from_utf8(std::slice::from_raw_parts(data, size).to_vec()).ok()
            } else {
                None
            };
            CredFree(cred.cast());
            value
        }
    }
    pub fn write(origin: &str, value: Option<&str>) {
        let mut name = target(origin);
        // SAFETY: name and blob live for the duration of each synchronous call.
        unsafe {
            CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0);
            if let Some(v) = value {
                let mut blob = v.as_bytes().to_vec();
                let c = CREDENTIALW {
                    Type: CRED_TYPE_GENERIC,
                    TargetName: name.as_mut_ptr(),
                    CredentialBlobSize: blob.len() as u32,
                    CredentialBlob: blob.as_mut_ptr(),
                    Persist: CRED_PERSIST_LOCAL_MACHINE,
                    ..Default::default()
                };
                if CredWriteW(&c, 0) == 0 {
                    log::warn!("无法保存空间会话，重启后需重新登录");
                }
            }
        }
    }
}
