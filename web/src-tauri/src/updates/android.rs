//! Android updates. Kotlin downloads into the app cache; Rust validates the
//! manifest and signature, then asks the system installer, which needs the
//! user's confirmation and the same signing certificate.
use super::Requests;
use crate::pending::Pending;
use anypath_update_source::{Feed, Target};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_anypath_installer::{InstallError, Installer};

/// File name of a verified APK in the cache.
pub type Package = String;
const MANIFEST_LIMIT: u64 = 64 * 1024;
const PACKAGE_LIMIT: u64 = 512 * 1024 * 1024;

pub fn check(
    app: &AppHandle,
    requests: &Requests,
    manual: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let feed = requests.feed.as_ref().ok_or("no update source")?;
    let target = requests.target;
    let installer = app.state::<Installer<Wry>>();
    let path = installer.fetch(&feed.manifest(target), "latest.json", MANIFEST_LIMIT)?;
    let data: serde_json::Value = serde_json::from_slice(&std::fs::read(path)?)?;
    feed.validate_manifest(&data, target)?;
    let version = data["version"].as_str().unwrap_or_default().to_owned();
    if !crate::version::newer(&version, env!("CARGO_PKG_VERSION")) {
        requests.finish("current", "已是最新版本");
        return Ok(());
    }
    if !requests.found(app, &version, manual) {
        return Ok(());
    }
    requests.finish("download", "");
    let name = target.file(&version);
    let done = AtomicBool::new(false);
    let path = std::thread::scope(|scope| {
        scope.spawn(|| {
            while !done.load(Ordering::Relaxed) {
                let t = installer.progress();
                let mut p = requests.progress.lock().unwrap();
                p.received = t.received;
                p.total = u64::try_from(t.total).ok();
                drop(p);
                std::thread::sleep(Duration::from_millis(300));
            }
        });
        let result = installer.fetch(&feed.package(&version, target), &name, PACKAGE_LIMIT);
        done.store(true, Ordering::Relaxed);
        result
    })?;
    requests.finish("verifying", "正在验证签名");
    let signature = data["platforms"][target.key()]["signature"]
        .as_str()
        .unwrap_or_default();
    if let Err(e) = feed.verify_package(&std::fs::read(&path)?, signature, &version) {
        let _ = std::fs::remove_file(&path);
        return Err(e.into());
    }
    requests.offer(app, &version, name);
    Ok(())
}

pub fn install(
    app: &AppHandle,
    requests: &Requests,
    pending: &mut Pending<Package>,
    version: &str,
    name: Package,
) -> Result<(), &'static str> {
    let result = app.state::<Installer<Wry>>().install(&name);
    // Keep the verified package until the new version starts, so a cancelled
    // system dialog or a missing permission can be retried from the notice.
    pending.offer(version, name);
    match result {
        Ok(()) => {
            requests.finish("ready", "请在系统安装界面确认更新");
            Ok(())
        }
        Err(InstallError::Permission) => {
            requests.finish("ready", "请允许 AnyPath 安装未知应用，返回后再次点击安装");
            Err("请允许 AnyPath 安装未知应用，返回后再次点击安装")
        }
        Err(InstallError::Failed(e)) => {
            log::warn!("Install: {e}");
            requests.finish("failed", "安装失败，请重试");
            Err("安装失败")
        }
    }
}

/// No release socket on Android; launch and periodic checks only.
pub fn listen(_: &AppHandle, _: Requests) {}

pub async fn fetch_manifest(
    app: &AppHandle,
    feed: &Feed,
    target: Target,
) -> Result<serde_json::Value, &'static str> {
    let path = app
        .state::<Installer<Wry>>()
        .fetch(&feed.manifest(target), "latest.json", MANIFEST_LIMIT)
        .map_err(|_| "连接更新源失败，请检查地址、证书和网络")?;
    let body = std::fs::read(path).map_err(|_| "无法读取更新清单")?;
    serde_json::from_slice(&body).map_err(|_| "更新清单格式错误")
}
