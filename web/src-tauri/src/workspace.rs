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
    #[cfg(windows)]
    pair: bool,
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
    fn stop(&self, _app: &AppHandle) {
        self.space.close();
        #[cfg(windows)]
        crate::device::stop(_app, &self.id);
    }
}
fn client(_app: &AppHandle, server: &str, cookie: Option<String>) -> Result<Arc<Space>> {
    #[cfg(windows)]
    let network = tauri::Manager::state::<crate::proxy::Network>(_app);
    #[cfg(windows)]
    let proxy = network
        .proxy
        .enabled
        .then_some(network.proxy.address.as_str());
    #[cfg(not(windows))]
    let proxy = None;
    Space::new(server, proxy, cookie).map(Arc::new)
}

#[tauri::command]
pub async fn open_workspace(
    app: AppHandle,
    spaces: State<'_, Workspaces>,
    server: String,
    pair: bool,
) -> Result<String> {
    let server = origin(&server)?.origin().ascii_serialization();
    #[cfg(not(windows))]
    if pair {
        return Err("仅 Windows 支持自动配对");
    }
    let id = nonce()?;
    let mut state = spaces.0.lock().unwrap();
    let cookie = state.saved.get(&server).cloned();
    let cookie = cookie.or_else(|| saved::read(&app, &server));
    let space = client(&app, &server, cookie)?;
    if let Some(old) = state.current.take() {
        old.stop(&app)
    }
    state.current = Some(Active {
        id: id.clone(),
        #[cfg(windows)]
        pair,
        space,
    });
    Ok(id)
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
        state.current.take().unwrap().stop(&app)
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
) -> Result<Reply> {
    if path == "device/pair" {
        return Err("请在本机授权配对");
    }
    let space = spaces.get(&id)?;
    if matches!(path.as_str(), "login" | "account/register") && space.authenticated() {
        return Err("请先退出当前账号");
    }
    let result = space.request(&path, body).await;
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
            c.is_some() || (space.authenticated() && r.status == 401 && path != "state")
        });
    if rotate {
        let cookie = result.as_ref().ok().and_then(|(_, value)| value.clone());
        let server = space.server();
        let next = client(&app, server, cookie.clone())?;
        active.stop(&app);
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
#[tauri::command]
pub async fn workspace_files(spaces: State<'_, Workspaces>, id: String) -> Result<String> {
    spaces.get(&id)?.files().await
}
#[cfg(windows)]
#[tauri::command]
pub async fn pair_workspace(
    app: AppHandle,
    spaces: State<'_, Workspaces>,
    id: String,
    label: String,
    profile: Option<crate::device::Profile>,
) -> Result<()> {
    let (space, challenge) = {
        let state = spaces.0.lock().unwrap();
        let s = state
            .current
            .as_ref()
            .filter(|s| s.id == id && s.pair && s.space.authenticated())
            .ok_or("请先登录并授权配对")?;
        if crate::device::running_for(&app, &id) {
            return Ok(());
        }
        let challenge =
            crate::device::pair(&app, s.space.server().into(), id.clone(), label, profile)?;
        (s.space.clone(), challenge)
    };
    let result = space
        .request(
            "device/pair",
            serde_json::json!({"challenge":challenge}).to_string(),
        )
        .await;
    if !result.is_ok_and(|(r, _)| r.status == 204) {
        crate::device::stop(&app, &id);
        return Err("自动配对失败，请返回本地空间重试");
    }
    Ok(())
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
