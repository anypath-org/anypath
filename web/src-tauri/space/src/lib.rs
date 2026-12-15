//! Origin-bound transport shared by all native targets. No remote HTML or
//! arbitrary URL/headers cross the IPC boundary.
use futures_util::{SinkExt, StreamExt};
use reqwest::{Client, Url, header};
use std::time::Duration;
use tokio_tungstenite::{
    WebSocketStream,
    tungstenite::{
        Message,
        handshake::{client::generate_key, derive_accept_key},
        protocol::{Role, WebSocketConfig},
    },
};
use tokio_util::sync::CancellationToken;
mod media;
pub mod store;
#[cfg(test)]
mod tests;

pub type Result<T> = std::result::Result<T, &'static str>;
const NETWORK: &str = "连接空间失败，请检查网络、代理和服务器";
const REGISTER_DEVICE: &str = "devices/register";
const CLOSED: &str = "已离开空间";
pub fn origin(server: &str) -> Result<Url> {
    let u = Url::parse(server).map_err(|_| "服务地址无效")?;
    if u.scheme() != "https"
        || u.host_str().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.path() != "/"
        || u.query().is_some()
        || u.fragment().is_some()
        || u.port() == Some(0)
        || matches!(
            u.host_str().unwrap().trim_end_matches('.'),
            "tauri.localhost" | "localhost"
        )
    {
        return Err("请输入 HTTPS 服务根地址");
    }
    Ok(u)
}
pub fn nonce() -> Result<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|_| "无法创建空间标识")?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}
#[derive(serde::Serialize)]
pub struct Reply {
    pub status: u16,
    pub body: String,
    pub poll: bool,
}
pub struct Space {
    client: Client,
    base: String,
    cookie: Option<String>,
    stop: CancellationToken,
    files: tokio::sync::OnceCell<String>,
    subscription: std::sync::Mutex<Option<CancellationToken>>,
}
impl Space {
    pub fn new(server: &str, proxy: Option<&str>, cookie: Option<String>) -> Result<Self> {
        let base = origin(server)?.origin().ascii_serialization();
        // Match the updater provider on Windows and support MinGW builds.
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            #[allow(deprecated)]
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let mut builder = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(8))
            .read_timeout(Duration::from_secs(45))
            .http1_only();
        // Android platform verification requires a separately initialized JVM bridge.
        #[cfg(target_os = "android")]
        {
            let roots =
                rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            let config = rustls::ClientConfig::builder()
                .with_root_certificates(roots)
                .with_no_client_auth();
            builder = builder.tls_backend_preconfigured(config);
        }
        if let Some(address) = proxy {
            builder = builder.proxy(reqwest::Proxy::all(address).map_err(|_| "代理设置无效")?);
        }
        Ok(Self {
            base,
            client: builder.build().map_err(|_| NETWORK)?,
            cookie,
            stop: CancellationToken::new(),
            files: Default::default(),
            subscription: Default::default(),
        })
    }
    pub fn close(&self) {
        self.stop.cancel()
    }
    pub fn authenticated(&self) -> bool {
        self.cookie.is_some() && !self.stop.is_cancelled()
    }
    pub fn server(&self) -> &str {
        &self.base
    }
    fn authorize(&self, req: reqwest::RequestBuilder) -> Result<reqwest::RequestBuilder> {
        if self.stop.is_cancelled() {
            return Err(CLOSED);
        }
        let mut h = header::HeaderValue::from_str(self.cookie.as_deref().ok_or("请登录")?)
            .map_err(|_| "会话无效")?;
        h.set_sensitive(true);
        Ok(req.header(header::COOKIE, h))
    }
    pub async fn request(&self, path: &str, body: String) -> Result<(Reply, Option<String>)> {
        if path == REGISTER_DEVICE {
            return Err("不支持的空间请求");
        }
        self.send(path, body).await
    }
    /// Registers this client as a device of the signed-in account. The reply
    /// holds the device credential, so only the host calls this; webview
    /// requests cannot reach it (docs/decisions/0009-device-mesh.md).
    pub async fn register_device(&self, body: String) -> Result<Reply> {
        self.send(REGISTER_DEVICE, body).await.map(|(r, _)| r)
    }
    async fn send(&self, path: &str, body: String) -> Result<(Reply, Option<String>)> {
        let get = matches!(path, "state" | "session" | "records" | "account" | "devices");
        // Routes that create a session or work without one (account mode).
        let public = matches!(
            path,
            "login" | "account/register" | "account/reset" | "account/code"
        );
        let signs_in = matches!(path, "login" | "account/register");
        if !get
            && !public
            && !matches!(
                path,
                "logout"
                    | "refresh"
                    | "device/pair"
                    | "account/password"
                    | "account/write-key"
                    | "account/delete"
                    | REGISTER_DEVICE
            )
            && !path
                .strip_prefix("devices/")
                .and_then(|p| p.strip_suffix("/revoke").or_else(|| p.strip_suffix("/downloader")))
                .is_some_and(|id| id.len() == 32 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
            && !path.strip_prefix("download?path=").is_some_and(|p| {
                !p.is_empty()
                    && p.len() < 16384
                    && p.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_.!~*'()%".contains(&b))
            })
        {
            return Err("不支持的空间请求");
        }
        if !public && self.cookie.is_none() {
            return Ok((
                Reply {
                    status: 401,
                    body: "请登录".into(),
                    poll: false,
                },
                None,
            ));
        }
        let url = format!(
            "{}/api/{}",
            self.base,
            if path == REGISTER_DEVICE { "devices" } else { path }
        );
        let mut req = if get {
            self.client.get(url)
        } else {
            self.client
                .post(url)
                .header(header::CONTENT_TYPE, "application/json")
                .body(body)
        };
        // A verification code for account deletion needs the session.
        if !signs_in && (!public || path == "account/code" && self.cookie.is_some()) {
            req = self.authorize(req)?
        }
        let work = async {
            let mut r = req
                .timeout(Duration::from_secs(30))
                .send()
                .await
                .map_err(|_| NETWORK)?;
            let status = r.status();
            if status.is_redirection() {
                return Err("空间接口不允许重定向");
            }
            let poll = r
                .headers()
                .get("x-anypath-transport")
                .is_some_and(|v| v == "poll");
            let cookie = if signs_in && status.is_success() {
                let raw = r
                    .headers()
                    .get(header::SET_COOKIE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.split(';').next())
                    .ok_or("服务端未提供会话")?;
                let (name, value) = raw.split_once('=').ok_or("会话格式无效")?;
                if !(name == "session"
                    || name
                        .strip_prefix("session_")
                        .is_some_and(|n| n.parse::<u16>().is_ok()))
                    || value.is_empty()
                    || raw.len() > 1024
                    || !value.bytes().all(|b| b.is_ascii_hexdigit() || b == b'.')
                {
                    return Err("会话格式无效");
                }
                Some(raw.to_owned())
            } else {
                None
            };
            let mut data = Vec::new();
            while let Some(chunk) = r.chunk().await.map_err(|_| NETWORK)? {
                if data.len() + chunk.len() > 128 * 1024 * 1024 {
                    return Err("空间响应过大");
                }
                data.extend_from_slice(&chunk)
            }
            let body = String::from_utf8(data).map_err(|_| "空间响应无效")?;
            Ok((
                Reply {
                    status: status.as_u16(),
                    body,
                    poll,
                },
                cookie,
            ))
        };
        tokio::select! {
            _ = self.stop.cancelled() => Err(CLOSED),
            result = work => result,
        }
    }
    pub async fn events(&self, send: impl Fn(&str) -> bool) -> Result<()> {
        let token = self.stop.child_token();
        if let Some(prev) = self.subscription.lock().unwrap().replace(token.clone()) {
            prev.cancel();
        }
        let work = async {
            let key = generate_key();
            let response = self
                .authorize(self.client.get(format!("{}/api/events", self.base)))?
                .header(header::CONNECTION, "Upgrade")
                .header(header::UPGRADE, "websocket")
                .header(header::SEC_WEBSOCKET_VERSION, "13")
                .header(header::SEC_WEBSOCKET_KEY, &key)
                .timeout(Duration::from_secs(12))
                .send()
                .await
                .map_err(|_| NETWORK)?;
            if response.status() != 101
                || response
                    .headers()
                    .get(header::SEC_WEBSOCKET_ACCEPT)
                    .and_then(|v| v.to_str().ok())
                    != Some(&derive_accept_key(key.as_bytes()))
            {
                return Err("无法订阅空间");
            }
            let stream = response.upgrade().await.map_err(|_| NETWORK)?;
            let config = WebSocketConfig::default()
                .max_message_size(Some(1024))
                .max_frame_size(Some(1024));
            let mut ws = WebSocketStream::from_raw_socket(stream, Role::Client, Some(config)).await;
            while let Some(Ok(msg)) = tokio::time::timeout(Duration::from_secs(50), ws.next())
                .await
                .map_err(|_| NETWORK)?
            {
                match msg {
                    Message::Text(t)
                        if matches!(t.as_str(), "sync" | "state" | "records" | "ping") =>
                    {
                        if !send(&t) {
                            break;
                        }
                    }
                    Message::Ping(_) => ws.flush().await.map_err(|_| NETWORK)?,
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            Ok(())
        };
        tokio::select! {
            _ = token.cancelled() => Ok(()),
            result = work => result,
        }
    }
}
