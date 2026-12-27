use super::*;
#[test]
fn only_https_roots() {
    assert!(origin("https://one.example:8443").is_ok());
    for bad in [
        "https://localhost",
        "http://test.org",
        "https://a:b@test.org",
        "https://a.test/private",
        "https://tauri.localhost",
    ] {
        assert!(origin(bad).is_err());
    }
}

#[tokio::test]
async fn rejects_other_routes_and_redirects() {
    use axum::{Router, response::Redirect, routing::get};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let app = Router::new()
            .route(
                "/api/account",
                get(|| async { Redirect::temporary("/api/session") }),
            )
            .route("/api/session", get(|| async { "private" }));
        axum::serve(listener, app).await.unwrap();
    });
    let mut client = Space::new("https://example.org", None, None).unwrap();
    client.base = format!("http://{addr}");
    // Records, downloads, files and pairing went away with their plugins.
    for path in [
        "../account",
        "records",
        "state",
        "refresh",
        "download?path=a",
        "device/pair",
        "account/write-key",
        "file",
        "events",
        "https://elsewhere.invalid",
    ] {
        assert!(client.request(path, String::new()).await.is_err(), "{path}");
    }
    assert_eq!(
        client
            .request("account", String::new())
            .await
            .unwrap()
            .0
            .status,
        401
    );
    client.cookie = Some("session=1.abcd".into());
    assert!(client.request("account", String::new()).await.is_err());
    client.close();
    assert!(client.request("session", String::new()).await.is_err());
}

#[tokio::test]
#[ignore = "runs inside scripts/smoke.sh with an isolated Go server"]
async fn native_smoke() {
    let mut login = Space::new("https://example.org", None, None).unwrap();
    // Only the test fixture uses HTTP on loopback, at the port that
    // scripts/local.sh chose.
    let port = std::env::var("ANYPATH_PORT").unwrap_or_else(|_| "8080".into());
    login.base = format!("http://127.0.0.1:{port}");
    let email = std::env::var("TEST_EMAIL").unwrap();
    let body = format!(
        r#"{{"email":"{email}","password":"{}"}}"#,
        std::env::var("TEST_PASSWORD").unwrap()
    );
    let (reply, cookie) = login.request("login", body).await.unwrap();
    assert_eq!(reply.status, 200);
    assert!(reply.body.contains(&email));
    assert!(
        cookie
            .as_ref()
            .is_some_and(|v| v.starts_with(&format!("session_{port}=")))
    );
    login.cookie = cookie;
    let client = std::sync::Arc::new(login);
    let api = |path: &'static str| client.request(path, String::new());
    assert_eq!(api("session").await.unwrap().0.status, 204);
    let seen = std::sync::Mutex::new(String::new());
    tokio::time::timeout(
        Duration::from_secs(5),
        client.events(|s| {
            *seen.lock().unwrap() = s.into();
            false
        }),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(*seen.lock().unwrap(), "sync");
    assert_eq!(api("logout").await.unwrap().0.status, 200);
    client.close();
}

#[tokio::test]
async fn account_routes() {
    use axum::{
        Router,
        http::HeaderMap,
        routing::{get, post},
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let cookie = |h: HeaderMap| {
            h.get("cookie")
                .map(|v| v.to_str().unwrap().to_owned())
                .unwrap_or_default()
        };
        let app = Router::new()
            .route(
                "/api/account/code",
                post(move |h: HeaderMap| async move { cookie(h) }),
            )
            .route(
                "/api/account/reset",
                post(|h: HeaderMap| async move {
                    match h.get("accept-language") {
                        Some(v) => format!("reset in {}", v.to_str().unwrap()),
                        None => "reset".into(),
                    }
                }),
            )
            .route(
                "/api/account/register",
                post(|| async {
                    (
                        [(
                            "set-cookie",
                            format!("session={}; Path=/; HttpOnly", "ab".repeat(32)),
                        )],
                        "{}",
                    )
                }),
            )
            .route(
                "/api/account",
                get(move |h: HeaderMap| async move { cookie(h) }),
            )
            .route(
                "/api/account/password",
                post(move |h: HeaderMap| async move { cookie(h) }),
            );
        axum::serve(listener, app).await.unwrap();
    });
    let mut client = Space::new("https://example.org", None, None).unwrap();
    client.base = format!("http://{addr}");
    // Signed-out requests reach only the public account routes.
    let (reply, _) = client.request("account/code", "{}".into()).await.unwrap();
    assert_eq!((reply.status, reply.body.as_str()), (200, ""));
    assert_eq!(
        client
            .request("account/reset", "{}".into())
            .await
            .unwrap()
            .0
            .body,
        "reset"
    );
    let reply = client.request_in("account/reset", "{}".into(), "en").await;
    assert_eq!(reply.unwrap().0.body, "reset in en");
    assert_eq!(
        client
            .request("account", String::new())
            .await
            .unwrap()
            .0
            .status,
        401
    );
    assert_eq!(
        client
            .request("account/password", String::new())
            .await
            .unwrap()
            .0
            .status,
        401
    );
    assert!(
        client
            .request("account/other", String::new())
            .await
            .is_err()
    );
    let (_, session) = client
        .request("account/register", "{}".into())
        .await
        .unwrap();
    let session = session.expect("registration returns a session");
    assert_eq!(session, format!("session={}", "ab".repeat(32)));
    client.cookie = Some(session.clone());
    assert_eq!(
        client
            .request("account", String::new())
            .await
            .unwrap()
            .0
            .body,
        session
    );
    assert_eq!(
        client
            .request("account/code", "{}".into())
            .await
            .unwrap()
            .0
            .body,
        session
    );
    assert_eq!(
        client
            .request("account/password", String::new())
            .await
            .unwrap()
            .0
            .body,
        session
    );
}

#[test]
fn saved_sessions() {
    let dir = std::env::temp_dir().join(format!("anypath-sessions-{}", nonce().unwrap()));
    let a = "https://space.anypath.org";
    let cookie = format!("session={}", "ab".repeat(32));
    assert_eq!(store::read(&dir, a), None);
    store::write(&dir, a, Some(&cookie)).unwrap();
    assert_eq!(store::read(&dir, a).as_deref(), Some(cookie.as_str()));
    assert_eq!(store::read(&dir, "https://other.example"), None);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for entry in std::fs::read_dir(&dir).unwrap() {
            let mode = entry.unwrap().metadata().unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "session files are private");
        }
        let mode = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700);
    }
    // Tampered or oversized files are ignored.
    for bad in ["session=zz", "other=ab", &"a".repeat(2000)] {
        store::write(&dir, a, Some(bad)).unwrap_err();
    }
    assert_eq!(store::read(&dir, a).as_deref(), Some(cookie.as_str()));
    store::write(&dir, a, None).unwrap();
    assert_eq!(store::read(&dir, a), None);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[tokio::test]
async fn device_routes() {
    use axum::{Router, routing::{get, post}};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let app = Router::new()
            .route(
                "/api/devices",
                get(|| async { "[]" }).post(|| async { r#"{"id":"x","credential":"apd_secret"}"# }),
            )
            .route("/api/devices/{id}/revoke", post(|| async { "revoked" }))
            .route("/api/devices/{id}/name", post(|body: String| async move { body }));
        axum::serve(listener, app).await.unwrap();
    });
    let mut client = Space::new("https://example.org", None, None).unwrap();
    client.base = format!("http://{addr}");
    client.cookie = Some("session=1.abcd".into());
    // The webview path cannot obtain a device credential.
    assert!(client.request("devices/register", "{}".into()).await.is_err());
    assert!(client.register_device("{}".into()).await.unwrap().body.contains("apd_secret"));
    assert_eq!(client.request("devices", String::new()).await.unwrap().0.body, "[]");
    let id = "0123456789abcdef0123456789abcdef";
    let revoke = format!("devices/{id}/revoke");
    assert_eq!(client.request(&revoke, String::new()).await.unwrap().0.body, "revoked");
    let rename = format!("devices/{id}/name");
    assert_eq!(client.request(&rename, r#"{"name":"Mini"}"#.into()).await.unwrap().0.body, r#"{"name":"Mini"}"#);
    let choose = format!("devices/{id}/downloader");
    assert!(client.request(&choose, String::new()).await.is_err());
    for bad in ["devices/ABC/revoke", "devices/../account/revoke", "devices/x", "devices/ABC/downloader", "devices/ABC/name", "devices/../account/name", "devices/name"] {
        assert!(client.request(bad, String::new()).await.is_err(), "{bad}");
    }
}

#[tokio::test]
async fn probes_spaces() {
    use axum::{Router, http::HeaderMap, response::Redirect, routing::get};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let app = Router::new().route(
            "/workspace/info",
            get(|h: HeaderMap| async move {
                use axum::response::IntoResponse;
                // The probe never carries a session.
                assert!(h.get("cookie").is_none());
                match h.get("host").and_then(|v| v.to_str().ok()).unwrap_or("") {
                    "moved.test" => Redirect::temporary("/elsewhere").into_response(),
                    "missing.test" => axum::http::StatusCode::NOT_FOUND.into_response(),
                    "large.test" => "x".repeat(64 * 1024 + 1).into_response(),
                    host => format!(r#"{{"application":"anypath","host":"{host}"}}"#)
                        .into_response(),
                }
            }),
        );
        axum::serve(listener, app).await.unwrap();
    });
    // Direct.
    let mut direct = Space::new("https://example.org", None, Some("session=1.abcd".into())).unwrap();
    direct.base = format!("http://{addr}");
    assert!(direct.info().await.unwrap().contains(r#""application":"anypath""#));
    // Through an HTTP proxy: the name only resolves at the proxy.
    let proxy = format!("http://{addr}");
    let via = |host: &str| {
        let mut s = Space::new("https://example.org", Some(&proxy), None).unwrap();
        s.base = format!("http://{host}");
        s
    };
    assert!(via("space.test").info().await.unwrap().contains(r#""host":"space.test""#));
    for bad in ["moved.test", "missing.test", "large.test"] {
        assert!(via(bad).info().await.is_err(), "{bad}");
    }
    let closed = via("space.test");
    closed.close();
    assert!(closed.info().await.is_err());
}

// Synced plugin data (openspec/changes/pomodoro-plugin): GET, PUT and DELETE
// of one document, keyed by publisher digest and plugin ID.
#[tokio::test]
async fn plugin_data_routes() {
    use axum::{Router, extract::Path, http::{HeaderMap, Method}, routing::any};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let app = Router::new().route(
            "/api/plugin-data/{key}",
            any(|method: Method, Path(key): Path<String>, headers: HeaderMap, body: String| async move {
                let cookie = headers.get("cookie").and_then(|v| v.to_str().ok()).unwrap_or("");
                format!("{method} {key} {cookie} {body}")
            }),
        );
        axum::serve(listener, app).await.unwrap();
    });
    let key = "0123456789abcdef0123456789abcdef.org.example.timer";
    let mut client = Space::new("https://example.org", None, None).unwrap();
    client.base = format!("http://{addr}");
    // Without a session nothing is sent.
    assert_eq!(client.plugin_data(key, "GET", String::new()).await.unwrap().status, 401);
    client.cookie = Some("session=1.abcd".into());
    assert_eq!(
        client.plugin_data(key, "GET", String::new()).await.unwrap().body,
        format!("GET {key} session=1.abcd ")
    );
    assert_eq!(
        client.plugin_data(key, "PUT", r#"{"value":"x","revision":0}"#.into()).await.unwrap().body,
        format!(r#"PUT {key} session=1.abcd {{"value":"x","revision":0}}"#)
    );
    assert_eq!(
        client.plugin_data(key, "DELETE", String::new()).await.unwrap().body,
        format!("DELETE {key} session=1.abcd ")
    );
    for method in ["POST", "PATCH", "get"] {
        assert!(client.plugin_data(key, method, String::new()).await.is_err(), "{method}");
    }
    for bad in [
        "0123456789abcdef0123456789abcdef",
        "0123456789ABCDEF0123456789abcdef.org.example",
        "0123456789abcdef0123456789abcdef.../account",
        "0123456789abcdef0123456789abcdef.a/b",
        "0123456789abcdef0123456789abcdef.a?b",
        "short.org.example",
    ] {
        assert!(client.plugin_data(bad, "GET", String::new()).await.is_err(), "{bad}");
    }
    // The ordinary request path does not reach it.
    assert!(client.request(&format!("plugin-data/{key}"), String::new()).await.is_err());
    client.close();
    assert!(client.plugin_data(key, "GET", String::new()).await.is_err());
}
