// Media tags cannot attach the native session. Expose only GET /file behind a
// random per-login capability on loopback. Never forward upstream scripts,
// response cookies, redirects or caller-selected target hosts.
use super::*;
use axum::{
    Router,
    body::Body,
    extract::Query,
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::get,
};
use std::sync::Arc;
#[derive(serde::Deserialize)]
struct File {
    path: String,
    save: Option<String>,
}
impl Space {
    pub async fn files(self: &Arc<Self>) -> Result<String> {
        if !self.authenticated() {
            return Err("请登录");
        }
        self.files
            .get_or_try_init(|| self.serve_files())
            .await
            .cloned()
    }
    async fn serve_files(self: &Arc<Self>) -> Result<String> {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|_| "无法启动本机文件服务")?;
        let host = listener.local_addr().map_err(|_| NETWORK)?.to_string();
        let path = format!("/{}/file", nonce()?);
        let endpoint = format!("http://{host}{path}");
        let space = self.clone();
        let stop = self.stop.clone();
        let handler = move |headers: HeaderMap, Query(file): Query<File>| async move {
            if headers.get(header::HOST).and_then(|v| v.to_str().ok()) != Some(&host) {
                return Err(StatusCode::NOT_FOUND);
            }
            tokio::select! {
                _ = space.stop.cancelled() => Err(StatusCode::GONE),
                result = space.stream(headers,file) => result,
            }
        };
        let router = Router::new().route(&path, get(handler));
        tokio::spawn(async move {
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(stop.cancelled_owned())
                .await;
        });
        Ok(endpoint)
    }
    async fn stream(
        &self,
        headers: HeaderMap,
        file: File,
    ) -> std::result::Result<Response, StatusCode> {
        let mut url =
            Url::parse(&format!("{}/api/file", self.base)).map_err(|_| StatusCode::BAD_REQUEST)?;
        url.query_pairs_mut().append_pair("path", &file.path);
        if file.save.is_some() {
            url.query_pairs_mut().append_pair("save", "1");
        }
        let mut req = self
            .authorize(self.client.get(url.clone()))
            .map_err(|_| StatusCode::UNAUTHORIZED)?;
        if let Some(range) = headers.get(header::RANGE) {
            req = req.header(header::RANGE, range)
        }
        let r = req.send().await.map_err(|_| StatusCode::BAD_GATEWAY)?;
        if !matches!(r.status().as_u16(), 200 | 206 | 416) {
            return Err(if r.status().is_redirection() {
                StatusCode::BAD_GATEWAY
            } else {
                r.status()
            });
        }
        let mut out = Response::builder()
            .status(r.status())
            .header("cache-control", "no-store")
            .header("x-content-type-options", "nosniff")
            .header("content-security-policy", "default-src 'none'; sandbox");
        for name in ["content-length", "content-range", "accept-ranges"] {
            if let Some(v) = r.headers().get(name) {
                out = out.header(name, v)
            }
        }
        let mime = r
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("");
        if file.save.is_none()
            && matches!(
                mime,
                "video/mp4"
                    | "video/webm"
                    | "audio/mpeg"
                    | "image/jpeg"
                    | "image/png"
                    | "image/gif"
                    | "image/webp"
            )
        {
            out = out.header(header::CONTENT_TYPE, mime);
        } else {
            let name = file.path.rsplit(['/', '\\']).next().unwrap_or("download");
            let encoded: String = url::form_urlencoded::byte_serialize(name.as_bytes()).collect();
            out = out
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header(
                    header::CONTENT_DISPOSITION,
                    format!(
                        "attachment; filename*=UTF-8''{}",
                        encoded.replace('+', "%20")
                    ),
                );
        }
        let stream = r
            .bytes_stream()
            .take_until(self.stop.clone().cancelled_owned());
        out.body(Body::from_stream(stream))
            .map_err(|_| StatusCode::BAD_GATEWAY)
    }
}
