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
