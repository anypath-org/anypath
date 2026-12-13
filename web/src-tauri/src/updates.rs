use crate::pending::Pending;
use crate::{
    network::Progress,
    proxy::{Network, Proxy},
};
use anypath_update_source::{Feed, Source};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::{
    sync::mpsc::{SyncSender, sync_channel},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::Update;
use tauri_plugin_updater::UpdaterExt;
use tungstenite::{Message, stream::MaybeTlsStream};

pub struct Notice {
    token: String,
    pending: Mutex<Pending<(Update, Vec<u8>)>>,
}

pub fn with_notice(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).expect("OS randomness unavailable");
    let token: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let script = include_str!("update-notice.js").replace("__NOTICE_SECRET__", &token);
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
    if let Some((update, bytes)) = pending.decide(&version, install)? {
        // The installer can exit the process without normal window events.
        crate::window_state::flush(&app);
        crate::sync_engine::shutdown(&app);
        // install re-verifies this specific signed package.
        if let Err(e) = update.install(&bytes) {
            crate::sync_engine::cancel_shutdown(&app);
            log::warn!("Install: {e}");
            pending.offer(&version, (update, bytes));
            requests.finish("failed", "安装失败，请重试");
            return Err("安装失败");
        }
    } else {
        requests.finish("deferred", "已暂缓更新，可手动重新检查");
    }
    Ok(())
}

fn refresh_notice(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.dispatchEvent(new Event('anypath-update'))");
    }
}

#[derive(Clone)]
pub struct Requests {
    pub feed: Option<Feed>,
    source: Source,
    path: PathBuf,
    tx: SyncSender<bool>,
    progress: Arc<Mutex<Progress>>,
}
impl Requests {
    fn queue(&self, manual: bool) {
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

async fn check(
    app: &AppHandle,
    requests: &Requests,
    manual: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let feed = requests.feed.as_ref().ok_or("no update source")?;
    let network = app.state::<Network>();
    let mut builder = app
        .updater_builder()
        .endpoints(vec![tauri::Url::parse(&feed.manifest())?])?
        .pubkey(feed.pubkey.clone())
        .timeout(Duration::from_secs(15))
        .configure_client(|c| {
            c.redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(10))
                .read_timeout(Duration::from_secs(45))
        });
    if network.proxy.enabled {
        builder = builder.proxy(tauri::Url::parse(&network.proxy.address)?);
    }
    let updater = builder.build()?;
    let Some(mut update) = updater.check().await? else {
        requests.finish("current", "已是最新版本");
        return Ok(());
    };
    let notice = app.state::<Notice>();
    let version = update.version.clone();
    requests.progress.lock().unwrap().version = version.clone();
    {
        let pending = notice.pending.lock().unwrap();
        if !pending.needs_download(&version, manual) {
            if pending.version() == Some(&version) {
                requests.finish("ready", "已下载并通过验签，请在左下角确认");
            } else {
                requests.finish("deferred", "已暂缓更新，可手动重新检查");
            }
            drop(pending);
            refresh_notice(app);
            return Ok(());
        }
    }
    let expected = feed.package(&version);
    if update.download_url.as_str() != expected {
        return Err("unexpected update URL".into());
    }
    // A slow but active transfer gets a longer deadline than the manifest.
    update.timeout = Some(Duration::from_secs(30 * 60));
    requests.finish("download", "");
    let bytes = update
        .download(
            |bytes, total| requests.progress.lock().unwrap().chunk(bytes, total),
            || requests.finish("verifying", "正在验证签名"),
        )
        .await?;
    let mut pending = notice.pending.lock().unwrap();
    pending.offer(&version, (update, bytes));
    requests.finish("ready", "已下载并通过验签，请在左下角确认");
    drop(pending);
    refresh_notice(app);
    Ok(())
}

// Public events are hints only. The updater independently checks the fixed
// manifest URL, version and signature before displaying a prompt.
fn listen(tx: &Requests, proxy: &Proxy) -> Result<(), Box<dyn std::error::Error>> {
    let mut socket = proxy.socket(tx.feed.as_ref().ok_or("no update source")?)?;
    let MaybeTlsStream::NativeTls(tls) = socket.get_ref() else {
        return Err("TLS required".into());
    };
    tls.get_ref()
        .set_read_timeout(Some(Duration::from_secs(55)))?;
    tls.get_ref()
        .set_write_timeout(Some(Duration::from_secs(10)))?;
    loop {
        match socket.read()? {
            Message::Text(v) if crate::version::newer(v.as_str(), env!("CARGO_PKG_VERSION")) => {
                tx.queue(false);
            }
            Message::Ping(_) => socket.flush()?,
            Message::Close(_) => return Ok(()),
            _ => {}
        }
    }
}

pub fn start(app: AppHandle) {
    let (sender, rx) = sync_channel(1);
    let path = app
        .path()
        .app_local_data_dir()
        .expect("app data")
        .join("update-source.json");
    // The current feed and validator only support x64 NSIS packages.
    let loaded = if cfg!(target_arch = "x86_64") {
        Source::load(&path)
    } else {
        Err("此架构暂不支持自动更新")
    };
    let result = loaded.as_ref().map_err(|e| *e).and_then(|s| s.resolve());
    let error = result.as_ref().err().copied();
    let tx = Requests {
        feed: result.unwrap_or(None),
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
    let proxy = app.state::<Network>().proxy.clone();
    let periodic = tx.clone();
    periodic.queue(false);
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_secs(30 * 60));
            periodic.queue(false);
        }
    });
    thread::spawn(move || {
        let mut delay = 1;
        loop {
            let started = Instant::now();
            if let Err(e) = listen(&tx, &proxy) {
                log::warn!("Release notifications: {e}");
            }
            if started.elapsed() > Duration::from_secs(60) {
                delay = 1
            }
            thread::sleep(Duration::from_secs(delay));
            delay = (delay * 2).min(30);
        }
    });
    thread::spawn(move || {
        let requests = app.state::<Requests>();
        for manual in rx {
            if let Err(e) = tauri::async_runtime::block_on(check(&app, &requests, manual)) {
                log::warn!("Updater: {e}");
                let mut p = requests.progress.lock().unwrap();
                p.message = match p.stage {
                    "download" => "下载中断或超时，请检查网络和代理后重试",
                    "verifying" => "安装包验签失败，已停止更新",
                    _ => "版本查询失败，请检查网络和代理后重试",
                };
                p.stage = "failed";
            }
        }
    });
}

fn local_settings(window: &tauri::WebviewWindow) -> Result<(), &'static str> {
    let url = window.url().map_err(|_| "无法读取窗口来源")?;
    if window.label() != "main"
        || !matches!(
            url.origin().ascii_serialization().as_str(),
            "http://tauri.localhost" | "https://tauri.localhost"
        )
    {
        return Err("只允许本地主窗口管理更新来源");
    }
    Ok(())
}

#[tauri::command]
pub fn read_update_source(
    window: tauri::WebviewWindow,
    requests: State<'_, Requests>,
) -> Result<serde_json::Value, &'static str> {
    local_settings(&window)?;
    let official = Source::default().resolve().ok().flatten();
    Ok(serde_json::json!({
        "settings":requests.source,
        "official":official.as_ref().map(|s|&s.origin),
        "officialKey":official.as_ref().map(|s|&s.pubkey),
        "installer":requests.feed.as_ref().map(|f|f.installer())
    }))
}

// Check compatibility before switching. Only a signed package can be installed.
async fn preflight(feed: &Feed, proxy: &Proxy) -> Result<(), &'static str> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none());
    if proxy.enabled {
        builder = builder.proxy(reqwest::Proxy::all(&proxy.address).map_err(|_| "代理设置无效")?);
    }
    let mut response = builder
        .build()
        .map_err(|_| "无法初始化更新检查")?
        .get(feed.manifest())
        .send()
        .await
        .map_err(|_| "连接更新源失败，请检查地址、证书和网络")?;
    if response.status() != reqwest::StatusCode::OK {
        return Err("未找到更新清单，请检查服务器的发布目录");
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "无法读取更新清单")? {
        if body.len() + chunk.len() > 65536 {
            return Err("更新清单过大");
        }
        body.extend_from_slice(&chunk);
    }
    feed.validate_manifest(&serde_json::from_slice(&body).map_err(|_| "更新清单格式错误")?)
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
    if !cfg!(target_arch = "x86_64") {
        return Err("此架构暂不支持自动更新");
    }
    let feed = settings.resolve()?;
    if let (Source::Custom { .. }, Some(target)) = (&settings, feed.as_ref()) {
        let proxy = app.state::<Network>().proxy.clone();
        preflight(target, &proxy).await?;
    }
    {
        let mut pending = notice.pending.lock().unwrap();
        settings.save(&requests.path)?;
        pending.retire();
    }
    refresh_notice(&app);
    app.request_restart();
    Ok(())
}
