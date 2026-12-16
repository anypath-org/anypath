use crate::network::{normalize, tunnel};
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

use anypath_update_source::Feed;
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct Proxy {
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

pub fn configure(ctx: &mut Context<Wry>) -> Network {
    let path = dirs::data_local_dir()
        .expect("missing local data directory")
        .join(&ctx.config().identifier)
        .join("proxy.json");
    let mut proxy: Proxy = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    // Recovery works even if the configured proxy can no longer load the UI.
    if proxy.enabled && shift() {
        proxy.recovery = true;
        proxy.enabled = false;
    }
    if proxy.enabled {
        if let Ok(address) = normalize(&proxy.address)
            && let Ok(_url) = tauri::Url::parse(&address)
        {
            // WKWebView only takes a proxy on macOS 14 and later, so pages on
            // macOS follow the system proxy (openspec/changes/mac-proxy).
            #[cfg(windows)]
            {
                let window = &mut ctx.config_mut().app.windows[0];
                // URL parsers omit the default port; retain an explicit port for WebView2.
                if address.ends_with(":80") {
                    window.additional_browser_args = Some(format!("--proxy-server={address}"));
                } else {
                    window.proxy_url = Some(_url);
                }
            }
            proxy.address = address;
        } else {
            proxy = Proxy::default();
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
    if settings.enabled {
        settings.address = normalize(&settings.address)?;
        tauri::Url::parse(&settings.address).map_err(|_| "代理地址无效")?;
        let requests = app.state::<crate::updates::Requests>();
        let (target, entry) = (requests.feed.clone(), requests.target);
        let test = settings.clone();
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
    } else {
        settings.address =
            normalize(&settings.address).unwrap_or_else(|_| network.proxy.address.clone());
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
