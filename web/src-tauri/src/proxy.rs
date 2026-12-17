use crate::network::{normalize, plan, tunnel};
use std::{fs, net::TcpStream, path::PathBuf, time::Duration};
use tauri::{AppHandle, Context, Manager, State, Wry};
use tungstenite::{WebSocket, stream::MaybeTlsStream};

// Whether Shift is held, read at start to bypass a proxy that stopped working.
#[cfg(windows)]
fn shift() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_SHIFT};
    unsafe { GetAsyncKeyState(VK_SHIFT as i32) < 0 }
}
#[cfg(target_os = "macos")]
fn shift() -> bool {
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceFlagsState(state: i32) -> u64;
    }
    // kCGEventSourceStateCombinedSessionState, kCGEventFlagMaskShift. Reading
    // modifier flags needs no accessibility permission.
    unsafe { CGEventSourceFlagsState(0) & 0x0002_0000 != 0 }
}
// Pages are bundled and do not use the proxy, so settings always open.
#[cfg(target_os = "linux")]
fn shift() -> bool {
    false
}

use anypath_update_source::Feed;
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct Proxy {
    /// Whether the client itself uses the proxy. Plugins may use the address
    /// without it.
    pub enabled: bool,
    pub address: String,
    #[serde(default, skip_deserializing, skip_serializing_if = "is_false")]
    recovery: bool,
}
fn is_false(value: &bool) -> bool {
    !*value
}
pub struct Network {
    path: PathBuf,
    pub proxy: Proxy,
}

pub fn configure(_ctx: &mut Context<Wry>) -> Network {
    let path = dirs::data_local_dir()
        .expect("missing local data directory")
        .join(&_ctx.config().identifier)
        .join("proxy.json");
    let mut proxy: Proxy = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    proxy.address = normalize(&proxy.address)
        .ok()
        .filter(|a| tauri::Url::parse(a).is_ok())
        .unwrap_or_default();
    proxy.enabled &= !proxy.address.is_empty();
    // Recovery works even if the configured proxy can no longer load the UI.
    if proxy.enabled && shift() {
        proxy.recovery = true;
        proxy.enabled = false;
    }
    // WKWebView only takes a proxy on macOS 14 and later, and WebKitGTK would
    // send requests to the local device proxy through it too. Pages on both
    // follow the system proxy (openspec/changes/mac-proxy, plugin-proxy).
    #[cfg(windows)]
    if proxy.enabled {
        let window = &mut _ctx.config_mut().app.windows[0];
        // URL parsers omit the default port; retain an explicit port for WebView2.
        if proxy.address.ends_with(":80") {
            window.additional_browser_args = Some(format!("--proxy-server={}", proxy.address));
        } else {
            window.proxy_url = tauri::Url::parse(&proxy.address).ok();
        }
    }
    Network { path, proxy }
}

impl Proxy {
    pub fn socket(
        &self,
        feed: &Feed,
        target: anypath_update_source::Target,
    ) -> Result<WebSocket<MaybeTlsStream<TcpStream>>, Box<dyn std::error::Error>> {
        if self.enabled {
            let stream = tunnel(&self.address, &feed.authority())?;
            Ok(tungstenite::client_tls(feed.socket(target), stream)?.0)
        } else {
            Ok(tungstenite::client::connect_with_config(feed.socket(target), None, 0)?.0)
        }
    }
}

#[tauri::command]
pub fn read_proxy(network: State<'_, Network>) -> Proxy {
    network.proxy.clone()
}

#[tauri::command]
pub async fn save_proxy(
    app: AppHandle,
    network: State<'_, Network>,
    mut settings: Proxy,
) -> Result<(), &'static str> {
    let (address, check) = plan(&network.proxy.address, settings.enabled, &settings.address)?;
    settings.address = address;
    if check {
        tauri::Url::parse(&settings.address).map_err(|_| "代理地址无效")?;
        let requests = app.state::<crate::updates::Requests>();
        let (target, entry) = (requests.feed.clone(), requests.target);
        let test = Proxy {
            enabled: true,
            ..settings.clone()
        };
        let task = tauri::async_runtime::spawn_blocking(move || match target {
            Some(feed) => test.socket(&feed, entry).is_ok(),
            None => crate::network::proxy_connection(&test.address).is_ok(),
        });
        let ok = tokio::time::timeout(Duration::from_secs(15), task)
            .await
            .map_err(|_| "代理连接超时，原配置未变")?
            .map_err(|_| "无法验证代理")?;
        if !ok {
            return Err("代理连接失败，请检查地址、端口和 HTTPS 隧道支持");
        }
    }
    let path = &network.path;
    let tmp = path.with_extension("tmp");
    let persist = || -> std::io::Result<()> {
        fs::create_dir_all(path.parent().unwrap())?;
        fs::write(&tmp, serde_json::to_vec(&settings)?)?;
        fs::rename(&tmp, path)
    };
    persist().map_err(|_| "保存代理设置失败")?;
    app.request_restart();
    Ok(())
}
