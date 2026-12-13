use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
pub fn hash(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
pub fn origin(server: &str) -> Result<Url, &'static str> {
    let u = Url::parse(server).map_err(|_| "服务地址无效")?;
    if u.scheme() != "https"
        || u.host_str().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.path() != "/"
        || u.query().is_some()
        || u.fragment().is_some()
        || matches!(u.host_str(), Some("tauri.localhost" | "localhost"))
    {
        return Err("请输入 HTTPS 服务根地址");
    }
    Ok(u)
}

#[tauri::command]
pub async fn open_workspace(
    app: AppHandle,
    server: String,
    pair: bool,
) -> Result<(), &'static str> {
    let url = origin(&server)?;
    let root = url.origin();
    let label = format!("space-{}", hash(&root.ascii_serialization()));
    if let Some(existing) = app.get_webview_window(&label) {
        #[cfg(windows)]
        if pair && !crate::device::running_for(&app, &label) {
            existing.destroy().map_err(|_| "请先关闭远程窗口")?;
            return Err("配对已结束，已关闭旧窗口，请重试连接");
        }
        let _ = existing.unminimize();
        existing.set_focus().map_err(|_| "无法切换窗口")?;
        return Ok(());
    }
    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .title(&server)
        .inner_size(1120., 760.)
        .min_inner_size(380., 520.)
        .on_navigation(move |next| next.origin() == root);
    #[cfg(windows)]
    {
        let net = app.state::<crate::proxy::Network>();
        if net.proxy.enabled {
            if net.proxy.address.ends_with(":80") {
                builder = builder
                    .additional_browser_args(&format!("--proxy-server={}", net.proxy.address));
            } else {
                builder =
                    builder.proxy_url(Url::parse(&net.proxy.address).map_err(|_| "代理无效")?);
            }
        }
        if pair {
            let expected = serde_json::to_string(&server).map_err(|_| "地址无效")?;
            let challenge = crate::device::pair(&app, server, label.clone())?;
            builder=builder.initialization_script(format!("if(window.top===window && location.origin==={expected})Object.defineProperty(window,'__ANYPATH_PAIR__',{{value:'{challenge}'}})"));
        }
    }
    #[cfg(not(windows))]
    if pair {
        return Err("此平台不支持内置下载设备");
    }
    if builder.build().is_err() {
        #[cfg(windows)]
        if pair {
            crate::device::stop(&app, &label);
        }
        return Err("无法打开远程空间");
    }
    Ok(())
}
#[tauri::command]
pub async fn close_workspace(app: AppHandle, server: String) -> Result<(), &'static str> {
    let id = format!(
        "space-{}",
        hash(&origin(&server)?.origin().ascii_serialization())
    );
    if let Some(win) = app.get_webview_window(&id) {
        win.destroy().map_err(|_| "请先关闭远程窗口")?;
    }
    Ok(())
}
