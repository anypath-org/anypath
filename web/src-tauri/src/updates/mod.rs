//! In-app updates. Every platform shares the channel feed, the native notice
//! and the pending package state; `platform` checks, downloads and installs.
use crate::pending::Pending;
use anypath_update_source::{Feed, Source, Target};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::{
    sync::mpsc::{SyncSender, sync_channel},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager, State};

#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
use desktop as platform;
#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
use android as platform;

#[derive(Clone, Default, serde::Serialize)]
pub struct Progress {
    pub stage: &'static str,
    pub version: String,
    pub received: u64,
    pub total: Option<u64>,
    pub message: &'static str,
    /// Why the last check or download failed, for the settings page.
    pub detail: String,
}
impl Progress {
    pub fn begin(&mut self) -> bool {
        if matches!(self.stage, "checking" | "download" | "verifying") {
            return false;
        }
        *self = Self {
            stage: "checking",
            ..Self::default()
        };
        true
    }
    pub fn chunk(&mut self, size: usize, total: Option<u64>) {
        self.stage = "download";
        self.received += size as u64;
        self.total = total;
    }
}

pub struct Notice {
    token: String,
    pending: Mutex<Pending<platform::Package>>,
}

pub fn with_notice(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).expect("OS randomness unavailable");
    let token: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let script = include_str!("../update-notice.js").replace("__NOTICE_SECRET__", &token);
    builder
        .manage(Notice {
            token,
            pending: Mutex::default(),
        })
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("update-notice")
                .js_init_script(script)
                .build(),
        )
}

#[tauri::command]
pub fn pending_update(notice: State<'_, Notice>) -> Option<String> {
    notice.pending.lock().unwrap().version().map(str::to_owned)
}

#[tauri::command]
pub async fn answer_update(
    app: AppHandle,
    notice: State<'_, Notice>,
    requests: State<'_, Requests>,
    version: String,
    install: bool,
    token: String,
) -> Result<(), &'static str> {
    if token != notice.token {
        return Err("无效的更新确认");
    }
    let mut pending = notice.pending.lock().unwrap();
    match pending.decide(&version, install)? {
        Some(package) => platform::install(&app, &requests, &mut pending, &version, package),
        None => {
            requests.finish("deferred", "已暂缓更新，可手动重新检查");
            Ok(())
        }
    }
}

fn refresh_notice(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.dispatchEvent(new Event('anypath-update'))");
    }
}

#[derive(Clone)]
pub struct Requests {
    pub feed: Option<Feed>,
    pub(crate) target: Target,
    source: Source,
    path: PathBuf,
    tx: SyncSender<bool>,
    progress: Arc<Mutex<Progress>>,
}
impl Requests {
    pub(crate) fn queue(&self, manual: bool) {
        if self.feed.is_none() {
            return;
        }
        let mut p = self.progress.lock().unwrap();
        if p.begin() && self.tx.try_send(manual).is_err() {
            p.stage = "failed";
            p.message = "更新服务不可用，请重启客户端";
        }
    }
    fn finish(&self, stage: &'static str, message: &'static str) {
        let mut p = self.progress.lock().unwrap();
        p.stage = stage;
        p.message = message;
    }
    /// Records a newer version. Returns false when nothing needs downloading:
    /// the package is already offered or the user declined it.
    fn found(&self, app: &AppHandle, version: &str, manual: bool) -> bool {
        self.progress.lock().unwrap().version = version.into();
        let notice = app.state::<Notice>();
        let pending = notice.pending.lock().unwrap();
        if pending.needs_download(version, manual) {
            return true;
        }
        if pending.version() == Some(version) {
            self.finish("ready", "已下载并通过验签，请在左下角确认");
        } else {
            self.finish("deferred", "已暂缓更新，可手动重新检查");
        }
        drop(pending);
        refresh_notice(app);
        false
    }
    fn offer(&self, app: &AppHandle, version: &str, package: platform::Package) {
        let notice = app.state::<Notice>();
        notice.pending.lock().unwrap().offer(version, package);
        self.finish("ready", "已下载并通过验签，请在左下角确认");
        refresh_notice(app);
    }
}

#[tauri::command]
pub fn check_updates(requests: State<'_, Requests>) -> &'static str {
    if requests.feed.is_none() {
        return "当前未启用更新";
    }
    requests.queue(true);
    "正在检查更新"
}

#[tauri::command]
pub fn update_progress(requests: State<'_, Requests>) -> Progress {
    requests.progress.lock().unwrap().clone()
}

pub fn start(app: AppHandle) {
    let (sender, rx) = sync_channel(1);
    let path = app
        .path()
        .app_local_data_dir()
        .expect("app data")
        .join("update-source.json");
    let target = Target::current();
    let loaded = match target {
        Some(_) => Source::load(&path),
        None => Err("此平台暂不支持自动更新"),
    };
    let result = loaded.as_ref().map_err(|e| *e).and_then(|s| s.resolve());
    let error = result.as_ref().err().copied();
    let tx = Requests {
        feed: result.unwrap_or(None),
        target: target.unwrap_or(Target::WindowsX64),
        source: loaded.unwrap_or(Source::Disabled {}),
        path,
        tx: sender,
        progress: Arc::default(),
    };
    app.manage(tx.clone());
    if tx.feed.is_none() {
        if let Some(message) = error {
            tx.finish("unconfigured", message)
        } else {
            tx.finish("disabled", "已禁用更新")
        }
        return;
    }
    let periodic = tx.clone();
    periodic.queue(false);
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_secs(30 * 60));
            periodic.queue(false);
        }
    });
    platform::listen(&app, tx);
    thread::spawn(move || {
        let requests = app.state::<Requests>();
        for manual in rx {
            if let Err(e) = platform::check(&app, &requests, manual) {
                log::warn!("Updater: {e}");
                let detail = failure(e.as_ref());
                let mut p = requests.progress.lock().unwrap();
                p.detail = detail;
                p.message = match p.stage {
                    "download" => "下载中断或超时，请检查网络后重试",
                    "verifying" => "安装包验签失败，已停止更新",
                    _ => "版本查询失败，请检查网络后重试",
                };
                p.stage = "failed";
            }
        }
    });
}

/// The error with its causes, shortened: the generic message alone cannot
/// tell a timeout from a certificate or manifest problem.
fn failure(e: &dyn std::error::Error) -> String {
    let mut text = e.to_string();
    let mut source = e.source();
    while let Some(cause) = source {
        let cause_text = cause.to_string();
        if !text.contains(&cause_text) {
            text.push_str(": ");
            text.push_str(&cause_text);
        }
        source = cause.source();
    }
    text.chars().take(300).collect()
}

fn local_settings(window: &tauri::WebviewWindow) -> Result<(), &'static str> {
    let url = window.url().map_err(|_| "无法读取窗口来源")?;
    if window.label() != "main" || !local_origin(&page_origin(&url)) {
        return Err("只允许本地主窗口管理更新来源");
    }
    Ok(())
}
/// The origin of a window URL. `Url::origin` is opaque for the custom scheme
/// that serves the bundled page on macOS and Linux, so build it by hand.
fn page_origin(url: &tauri::Url) -> String {
    if url.scheme() != "tauri" {
        return url.origin().ascii_serialization();
    }
    match (url.host_str(), url.port()) {
        (Some(host), None) => format!("tauri://{host}"),
        _ => "null".into(),
    }
}
/// Bundled pages: Windows and Android use tauri.localhost, macOS and Linux tauri://localhost.
fn local_origin(origin: &str) -> bool {
    matches!(
        origin,
        "http://tauri.localhost" | "https://tauri.localhost" | "tauri://localhost"
    )
}

#[tauri::command]
pub fn read_update_source(
    window: tauri::WebviewWindow,
    requests: State<'_, Requests>,
) -> Result<serde_json::Value, &'static str> {
    local_settings(&window)?;
    let official = Source::default().resolve().ok().flatten();
    // Only Windows x64 has a fixed installer link; other platforms use the website.
    let installer = requests
        .feed
        .as_ref()
        .filter(|_| requests.target == Target::WindowsX64)
        .map(|f| f.installer());
    Ok(serde_json::json!({
        "settings":requests.source,
        "official":official.as_ref().map(|s|&s.origin),
        "officialKey":official.as_ref().map(|s|&s.pubkey),
        "installer":installer
    }))
}

#[tauri::command]
pub async fn save_update_source(
    app: AppHandle,
    window: tauri::WebviewWindow,
    settings: Source,
    requests: State<'_, Requests>,
    notice: State<'_, Notice>,
) -> Result<(), &'static str> {
    local_settings(&window)?;
    if Target::current().is_none() {
        return Err("此平台暂不支持自动更新");
    }
    let feed = settings.resolve()?;
    // Check compatibility before switching. Only a signed package can be installed.
    if let (Source::Custom { .. }, Some(target)) = (&settings, feed.as_ref()) {
        let data = platform::fetch_manifest(&app, target, requests.target).await?;
        target.validate_manifest(&data, requests.target)?;
    }
    {
        let mut pending = notice.pending.lock().unwrap();
        settings.save(&requests.path)?;
        pending.retire();
    }
    refresh_notice(&app);
    // Android cannot relaunch itself; the settings page asks the user to reopen.
    #[cfg(desktop)]
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_duplicate() {
        let mut p = Progress::default();
        assert!(p.begin());
        assert!(!p.begin());
        p.chunk(100, Some(300));
        p.chunk(50, Some(300));
        assert_eq!((p.received, p.total), (150, Some(300)));
        assert!(!p.begin());
        p.stage = "failed";
        assert!(p.begin());
        assert_eq!(p.received, 0);
    }
    #[test]
    fn bundled_pages() {
        // macOS and Linux serve the bundled page from a custom scheme, whose
        // URL origin is opaque ("null").
        for page in [
            "tauri://localhost/",
            "tauri://localhost/index.html#/settings",
            "http://tauri.localhost/",
        ] {
            let url = tauri::Url::parse(page).unwrap();
            assert!(local_origin(&page_origin(&url)), "{page}");
            if url.scheme() == "tauri" {
                assert_eq!(url.origin().ascii_serialization(), "null");
            }
        }
        for page in [
            "https://releases.anypath.org/",
            "http://localhost:5173/",
            "tauri://example.org/",
            "tauri://localhost:8080/",
            "data:text/html,x",
        ] {
            let url = tauri::Url::parse(page).unwrap();
            assert!(!local_origin(&page_origin(&url)), "{page}");
        }
    }
    #[test]
    fn bundled_origins() {
        for origin in ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"] {
            assert!(local_origin(origin), "{origin}");
        }
        for origin in ["https://releases.anypath.org", "http://localhost:5173", "null"] {
            assert!(!local_origin(origin), "{origin}");
        }
    }
}

#[cfg(test)]
mod failure_tests {
    #[derive(Debug)]
    struct Outer(std::io::Error);
    impl std::fmt::Display for Outer {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("error sending request")
        }
    }
    impl std::error::Error for Outer {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            Some(&self.0)
        }
    }
    #[test]
    fn failure_names_the_cause() {
        let e = Outer(std::io::Error::new(std::io::ErrorKind::TimedOut, "operation timed out"));
        assert_eq!(super::failure(&e), "error sending request: operation timed out");
        let long = std::io::Error::other("x".repeat(1000));
        assert_eq!(super::failure(&long).chars().count(), 300);
    }
}
