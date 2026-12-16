//! Desktop updates through the Tauri updater: Windows NSIS, macOS .app.tar.gz
//! and Linux AppImage. DEB installs only report the new version.
use super::Requests;
use crate::pending::Pending;
use anypath_update_source::{Feed, Target};
use std::{
    thread,
    time::{Duration, Instant},
};
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};
use tungstenite::{Message, WebSocket, stream::MaybeTlsStream};

pub type Package = (Update, Vec<u8>);

/// DEB and other system packages are upgraded by the user from the website.
fn manual_only() -> bool {
    #[cfg(target_os = "linux")]
    {
        use tauri::utils::{config::BundleType, platform::bundle_type};
        bundle_type() != Some(BundleType::AppImage) || std::env::var_os("APPIMAGE").is_none()
    }
    #[cfg(not(target_os = "linux"))]
    false
}

// Windows and macOS have a client proxy setting; Linux connects directly.
#[cfg(any(windows, target_os = "macos"))]
fn proxy(app: &AppHandle) -> Option<String> {
    use tauri::Manager;
    let network = app.state::<crate::proxy::Network>();
    network
        .proxy
        .enabled
        .then(|| network.proxy.address.clone())
}
#[cfg(not(any(windows, target_os = "macos")))]
fn proxy(_: &AppHandle) -> Option<String> {
    None
}

pub fn check(
    app: &AppHandle,
    requests: &Requests,
    manual: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    tauri::async_runtime::block_on(check_async(app, requests, manual))
}

async fn check_async(
    app: &AppHandle,
    requests: &Requests,
    manual: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let feed = requests.feed.as_ref().ok_or("no update source")?;
    let target = requests.target;
    let mut builder = app
        .updater_builder()
        .endpoints(vec![tauri::Url::parse(&feed.manifest(target))?])?
        .pubkey(feed.pubkey.clone())
        .target(target.key())
        // Certificate checks by the system can take long on some networks.
        .timeout(Duration::from_secs(45))
        .configure_client(|c| {
            c.redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(30))
                .read_timeout(Duration::from_secs(45))
        });
    if let Some(address) = proxy(app) {
        builder = builder.proxy(tauri::Url::parse(&address)?);
    }
    let updater = builder.build()?;
    let Some(mut update) = updater.check().await? else {
        requests.finish("current", "已是最新版本");
        return Ok(());
    };
    let version = update.version.clone();
    if manual_only() {
        requests.progress.lock().unwrap().version = version;
        requests.finish("manual", "有新版本可用，请从官网下载安装包");
        return Ok(());
    }
    if !requests.found(app, &version, manual) {
        return Ok(());
    }
    if update.download_url.as_str() != feed.package(&version, target) {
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
    requests.offer(app, &version, (update, bytes));
    Ok(())
}

pub fn install(
    app: &AppHandle,
    requests: &Requests,
    pending: &mut Pending<Package>,
    version: &str,
    (update, bytes): Package,
) -> Result<(), &'static str> {
    // The Windows installer can exit the process without normal window events.
    crate::window_state::flush(app);
    // install re-verifies this specific signed package.
    if let Err(e) = update.install(&bytes) {
        log::warn!("Install: {e}");
        pending.offer(version, (update, bytes));
        requests.finish("failed", "安装失败，请重试");
        return Err("安装失败，请重试");
    }
    // Windows has already handed over to the installer. macOS and Linux
    // replaced the app in place and start the new version here.
    #[cfg(not(windows))]
    app.restart();
    #[allow(unreachable_code)]
    Ok(())
}

fn socket(
    app: &AppHandle,
    feed: &Feed,
    target: Target,
) -> Result<WebSocket<MaybeTlsStream<std::net::TcpStream>>, Box<dyn std::error::Error>> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri::Manager;
        return app.state::<crate::proxy::Network>().proxy.socket(feed, target);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = app;
        Ok(tungstenite::client::connect_with_config(feed.socket(target), None, 0)?.0)
    }
}

// Public events are hints only. The updater independently checks the fixed
// manifest URL, version and signature before displaying a prompt.
fn subscribe(app: &AppHandle, tx: &Requests) -> Result<(), Box<dyn std::error::Error>> {
    let mut socket = socket(app, tx.feed.as_ref().ok_or("no update source")?, tx.target)?;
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

pub fn listen(app: &AppHandle, tx: Requests) {
    let app = app.clone();
    thread::spawn(move || {
        let mut delay = 1;
        loop {
            let started = Instant::now();
            if let Err(e) = subscribe(&app, &tx) {
                log::warn!("Release notifications: {e}");
            }
            if started.elapsed() > Duration::from_secs(60) {
                delay = 1
            }
            thread::sleep(Duration::from_secs(delay));
            delay = (delay * 2).min(30);
        }
    });
}

pub async fn fetch_manifest(
    app: &AppHandle,
    feed: &Feed,
    target: Target,
) -> Result<serde_json::Value, &'static str> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none());
    if let Some(address) = proxy(app) {
        builder = builder.proxy(reqwest::Proxy::all(&address).map_err(|_| "代理设置无效")?);
    }
    let mut response = builder
        .build()
        .map_err(|_| "无法初始化更新检查")?
        .get(feed.manifest(target))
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
    serde_json::from_slice(&body).map_err(|_| "更新清单格式错误")
}
