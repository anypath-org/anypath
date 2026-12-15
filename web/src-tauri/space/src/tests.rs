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
                "/api/records",
                get(|| async { Redirect::temporary("/api/session") }),
            )
            .route(
                "/api/file",
                get(|| async { Redirect::temporary("/api/session") }),
            )
            .route("/api/session", get(|| async { "private" }));
        axum::serve(listener, app).await.unwrap();
    });
    let mut client = Space::new("https://example.org", None, None).unwrap();
    client.base = format!("http://{addr}");
    for path in [
        "../records",
        "download?path=a&next=private",
        "file",
        "records/abc",
        "events",
        "https://elsewhere.invalid",
    ] {
        assert!(client.request(path, String::new()).await.is_err());
    }
    assert_eq!(
        client
            .request("records", String::new())
            .await
            .unwrap()
            .0
            .status,
        401
    );
    client.cookie = Some("session=1.abcd".into());
    let client = std::sync::Arc::new(client);
    assert!(client.request("records", String::new()).await.is_err());
    let root = client.files().await.unwrap();
    let url = format!("{root}?path=file");
    let http = Client::builder().no_proxy().build().unwrap();
    assert_eq!(http.get(&url).send().await.unwrap().status(), 502);
    assert_eq!(
        http.get(&url)
            .header("Host", "other.invalid")
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    client.close();
    assert!(client.files().await.is_err());
    assert!(client.request("session", String::new()).await.is_err());
    assert!(
        http.get(&url)
            .send()
            .await
            .map_or(true, |r| !r.status().is_success())
    );
}

#[tokio::test]
#[ignore = "runs inside scripts/smoke.sh with an isolated Go server"]
async fn native_smoke() {
    let mut login = Space::new("https://example.org", None, None).unwrap();
    // Only the test fixture uses HTTP on a fixed loopback address.
    login.base = "http://127.0.0.1:8080".into();
    let body = format!(
        r#"{{"username":"admin","password":"{}"}}"#,
        std::env::var("TEST_PASSWORD").unwrap()
    );
    let (reply, cookie) = login.request("login", body).await.unwrap();
    assert_eq!(reply.status, 200);
    assert!(reply.body.is_empty());
    assert!(
        cookie
            .as_ref()
            .is_some_and(|v| v.starts_with("session_8080="))
    );
    login.cookie = cookie;
    let client = std::sync::Arc::new(login);
    let api = |path: &'static str| client.request(path, String::new());
    assert!(api("records").await.unwrap().0.body.contains("测试数据"));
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
    if let Ok(challenge) = std::env::var("ANYPATH_TEST_CHALLENGE") {
        let body = format!(r#"{{"challenge":"{challenge}"}}"#);
        assert_eq!(
            client.request("device/pair", body).await.unwrap().0.status,
            204
        );
    }
    for _ in 0..60 {
        if api("state").await.unwrap().0.status == 200 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    assert_eq!(api("state").await.unwrap().0.status, 200);
    assert_eq!(api("refresh").await.unwrap().0.status, 200);
    for _ in 0..60 {
        if api("state")
            .await
            .unwrap()
            .0
            .body
            .contains("native check.txt")
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(
        api("download?path=native%20check.txt")
            .await
            .unwrap()
            .0
            .status,
        200
    );
    let root = client.files().await.unwrap();
    let file = format!("{root}?path=测试%20图片.png");
    let http = Client::builder().no_proxy().build().unwrap();
    let partial = http
        .get(&file)
        .header("range", "bytes=0-19")
        .send()
        .await
        .unwrap();
    assert_eq!(partial.status(), 206);
    assert!(partial.headers().contains_key("content-range"));
    assert_eq!(partial.bytes().await.unwrap().len(), 20);
    let save = http.get(format!("{file}&save=1")).send().await.unwrap();
    assert!(
        save.headers()["content-disposition"]
            .to_str()
            .unwrap()
            .starts_with("attachment")
    );
    assert_eq!(
        save.bytes().await.unwrap().as_ref(),
        include_bytes!("../../icons/128x128.png")
    );
    let downloaded = format!("{root}?path=native%20check.txt&save=1");
    for _ in 0..60 {
        if http.get(&downloaded).send().await.unwrap().status() == 200 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(
        http.get(downloaded)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap(),
        "native\n"
    );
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
            .route("/api/account/reset", post(|| async { "reset" }))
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
                "/api/account/write-key",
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
            .request("account/write-key", String::new())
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
            .request("account/write-key", String::new())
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
            .route("/api/devices/{id}/downloader", post(|| async { "chosen" }));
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
    let choose = format!("devices/{id}/downloader");
    assert_eq!(client.request(&choose, String::new()).await.unwrap().0.body, "chosen");
    for bad in ["devices/ABC/revoke", "devices/../account/revoke", "devices/x", "devices/ABC/downloader"] {
        assert!(client.request(bad, String::new()).await.is_err(), "{bad}");
    }
}
