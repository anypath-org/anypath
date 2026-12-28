//! Android side of AnyPath updates. Kotlin only transfers files into the app
//! cache and hands a package to the system installer; manifest validation and
//! signature checks stay in Rust (anypath-update-source). The plugin also keeps
//! the page clear of the system bars, which only native code can measure,
//! and places saved files in the system downloads folder.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{
    Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};

#[cfg(target_os = "android")]
pub struct Installer<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[derive(Serialize)]
struct Fetch<'a> {
    url: &'a str,
    name: &'a str,
    limit: u64,
}
#[derive(Serialize)]
struct Name<'a> {
    name: &'a str,
}
#[derive(Serialize)]
struct Appearance {
    dark: bool,
}
#[derive(Serialize)]
struct Export<'a> {
    path: &'a std::path::Path,
    name: &'a str,
}
#[derive(Deserialize)]
struct Exported {
    name: String,
}
#[derive(Serialize)]
struct Data<'a> {
    data: &'a [u8],
}
#[derive(Serialize)]
struct Wrapped<'a> {
    text: &'a str,
}
#[derive(Deserialize)]
struct Text {
    text: String,
}
#[derive(Deserialize)]
struct Unwrapped {
    /// Absent when the Keystore no longer has the wrapping key.
    data: Option<Vec<u8>>,
}
#[derive(Deserialize)]
struct Fetched {
    path: PathBuf,
}
#[derive(Clone, Copy, Default, Deserialize)]
pub struct Transfer {
    pub received: u64,
    pub total: i64,
}
pub enum InstallError {
    /// The user must allow AnyPath to install unknown apps first.
    Permission,
    Failed(String),
}

#[cfg(target_os = "android")]
impl<R: Runtime> Installer<R> {
    /// HTTPS GET without redirects into the cache, at most `limit` bytes.
    pub fn fetch(&self, url: &str, name: &str, limit: u64) -> Result<PathBuf, String> {
        self.0
            .run_mobile_plugin::<Fetched>("fetch", Fetch { url, name, limit })
            .map(|f| f.path)
            .map_err(|e| e.to_string())
    }
    /// Colors the strips behind the system bars for the theme the page shows.
    pub fn appearance(&self, dark: bool) {
        let _ = self.0.run_mobile_plugin::<()>("appearance", Appearance { dark });
    }
    /// Copies a file from the app's cache/downloads into the system downloads
    /// folder, where the user finds it; the caller removes the original.
    /// Returns the name it got there.
    pub fn export(&self, path: &std::path::Path, name: &str) -> Result<String, String> {
        use tauri::plugin::mobile::PluginInvokeError;
        match self.0.run_mobile_plugin::<Exported>("export", Export { path, name }) {
            Ok(e) => Ok(e.name),
            Err(PluginInvokeError::InvokeRejected(e)) => Err(e.message.unwrap_or_else(|| "无法保存到下载文件夹".into())),
            Err(_) => Err("无法保存到下载文件夹".into()),
        }
    }
    /// Encrypts a key with one that never leaves the Android Keystore.
    pub fn wrap_key(&self, key: &[u8; 32]) -> Result<String, String> {
        self.0
            .run_mobile_plugin::<Text>("wrapKey", Data { data: key })
            .map(|t| t.text)
            .map_err(|_| "无法把密钥存进系统安全存储".into())
    }
    /// None when the Keystore no longer has the wrapping key, as on another
    /// phone restored from a backup.
    pub fn unwrap_key(&self, text: &str) -> Result<Option<[u8; 32]>, String> {
        let failed = || "无法读取系统安全存储，请解锁后重试".to_string();
        self.0
            .run_mobile_plugin::<Unwrapped>("unwrapKey", Wrapped { text })
            .map_err(|_| failed())?
            .data
            .map(|d| d.try_into().map_err(|_| failed()))
            .transpose()
    }
    /// Bytes received by the transfer in progress.
    pub fn progress(&self) -> Transfer {
        self.0
            .run_mobile_plugin("progress", ())
            .unwrap_or_default()
    }
    /// Starts a PackageInstaller session; the system asks the user to confirm.
    pub fn install(&self, name: &str) -> Result<(), InstallError> {
        use tauri::plugin::mobile::PluginInvokeError;
        match self.0.run_mobile_plugin::<()>("install", Name { name }) {
            Ok(()) => Ok(()),
            Err(PluginInvokeError::InvokeRejected(e)) if e.code.as_deref() == Some("permission") => {
                Err(InstallError::Permission)
            }
            Err(e) => Err(InstallError::Failed(e.to_string())),
        }
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("anypath-installer")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _app.manage(Installer(
                _api.register_android_plugin("org.anypath.installer", "InstallerPlugin")?,
            ));
            Ok(())
        })
        .build()
}
