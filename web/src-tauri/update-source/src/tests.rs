use super::*;
use serde_json::json;
fn example() -> Source {
    let key = format!(
        "untrusted comment: test\n{}\n",
        BASE64_STANDARD.encode([b"Ed".as_slice(), &[3; 40]].concat())
    );
    Source::Custom {
        server: "https://Updates.Example.org:8443/".into(),
        pubkey: BASE64_STANDARD.encode(key),
    }
}
#[test]
fn modes() {
    let cfg = example();
    let feed = cfg.resolve().unwrap().unwrap();
    assert_eq!(
        feed.manifest(),
        "https://updates.example.org:8443/updates/windows/latest.json"
    );
    assert_eq!(feed.socket(), "wss://updates.example.org:8443/ws/releases");
    assert_eq!(feed.authority(), "updates.example.org:8443");
    assert!((Source::Disabled {}).resolve().unwrap().is_none());
    assert!(matches!(Source::default(), Source::Official {}));
    assert!(
        serde_json::from_str::<Source>(r#"{"mode":"official","server":"https://foo.example"}"#)
            .is_err()
    );
}
#[test]
fn invalid_input() {
    let Source::Custom { server, pubkey } = example() else {
        unreachable!()
    };
    for url in [
        "http://local",
        "https://u:p@a.test",
        "https://a.test?x=1",
        "https://a.test/x/..",
        "https://a.test/#x",
        "https://a.test:0",
        "https://a.test\\abc",
        "https://a.test\nfile",
    ] {
        assert!(
            Source::Custom {
                server: url.into(),
                pubkey: pubkey.clone()
            }
            .resolve()
            .is_err(),
            "{url}"
        );
    }
    for key in ["", "secret", "YWJj"] {
        assert!(
            Source::Custom {
                server: server.clone(),
                pubkey: key.into()
            }
            .resolve()
            .is_err()
        );
    }
}
#[test]
fn release_binding() {
    let feed = example().resolve().unwrap().unwrap();
    let mut sig = [3; 74];
    sig[..2].copy_from_slice(b"ED");
    let signature = |s: [u8; 74]| {
        BASE64_STANDARD.encode(format!(
            "untrusted comment: test\n{}\ntrusted comment: timestamp:0\tversion:1.2.3\n{}\n",
            BASE64_STANDARD.encode(s),
            BASE64_STANDARD.encode([1; 64])
        ))
    };
    let mut data = json!({"version":"1.2.3","platforms":{"windows-x86_64":{"url":feed.package("1.2.3"),"signature":signature(sig)}}});
    assert!(feed.validate_manifest(&data).is_ok());
    sig[2] = 9;
    data["platforms"]["windows-x86_64"]["signature"] = json!(signature(sig));
    assert!(feed.validate_manifest(&data).is_err());
    sig[2] = 3;
    data["platforms"]["windows-x86_64"]["signature"] = json!(signature(sig));
    data["platforms"]["windows-x86_64"]["url"] = json!("https://other.example.org/file.exe");
    assert!(feed.validate_manifest(&data).is_err());
}
#[test]
fn persisted_selection_and_corrupt_file() {
    let path = std::env::temp_dir().join(format!("ap-source-{}.json", std::process::id()));
    assert_eq!(Source::load(&path), Ok(Source::default()));
    for choice in [example(), Source::Disabled {}, Source::Beta {}, Source::default()] {
        choice.save(&path).unwrap();
        assert_eq!(Source::load(&path), Ok(choice));
    }
    fs::write(&path, b"bad").unwrap();
    assert!(Source::load(&path).is_err());
    fs::remove_file(path).unwrap();
}
#[test]
fn bundled_endpoint() {
    let config = official();
    if config["pubkey"] == "" {
        assert!(Source::default().resolve().is_err());
        return;
    }
    let feed = Source::default().resolve().unwrap().unwrap();
    assert_eq!(config["endpoints"][0], feed.manifest());
    assert!(feed.authority().ends_with(":443"));
    assert_eq!(config["requireSignedVersion"], true);
}

#[test]
#[ignore = "requires a published manifest for this distribution"]
fn published_manifest_matches_channel() {
    let raw = fs::read(std::env::var("ANYPATH_TEST_MANIFEST").unwrap()).unwrap();
    let data = serde_json::from_slice(&raw).unwrap();
    let feed = Source::default().resolve().unwrap().unwrap();
    feed.validate_manifest(&data).unwrap();
    let mirror = Source::Custom {
        server: feed.origin,
        pubkey: feed.pubkey,
    }
    .resolve()
    .unwrap()
    .unwrap();
    mirror.validate_manifest(&data).unwrap();
    // The beta feed may serve a promoted stable release from its own directory.
    if let Ok(path) = std::env::var("ANYPATH_TEST_BETA_MANIFEST") {
        let beta: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        let channel = (Source::Beta {}).resolve().unwrap().unwrap();
        channel.validate_manifest(&beta).unwrap();
        let stable = Source::default().resolve().unwrap().unwrap();
        assert!(stable.validate_manifest(&beta).is_err());
        assert!(channel.validate_manifest(&data).is_err());
    }
    assert!(
        example()
            .resolve()
            .unwrap()
            .unwrap()
            .validate_manifest(&data)
            .is_err()
    );
}

fn signed(version: &str) -> String {
    let mut sig = [3; 74];
    sig[..2].copy_from_slice(b"ED");
    BASE64_STANDARD.encode(format!(
        "untrusted comment: test\n{}\ntrusted comment: timestamp:0\tversion:{version}\n{}\n",
        BASE64_STANDARD.encode(sig),
        BASE64_STANDARD.encode([1; 64])
    ))
}
fn manifest(version: &str, url: String) -> serde_json::Value {
    json!({"version":version,"platforms":{"windows-x86_64":{"url":url,"signature":signed(version)}}})
}
#[test]
fn beta_channel() {
    let config = official();
    if config["pubkey"] == "" {
        assert!((Source::Beta {}).resolve().is_err());
        return;
    }
    let stable = Source::default().resolve().unwrap().unwrap();
    let beta = (Source::Beta {}).resolve().unwrap().unwrap();
    assert_eq!(beta.origin, stable.origin);
    assert_eq!(beta.pubkey, stable.pubkey);
    assert_eq!(
        beta.manifest(),
        format!("{}/updates/windows-beta/latest.json", stable.origin)
    );
    assert_eq!(
        beta.package("1.0.10-beta.1"),
        format!(
            "{}/updates/windows-beta/AnyPath_1.0.10-beta.1_x64-setup.exe",
            stable.origin
        )
    );
    assert_eq!(beta.installer(), format!("{}/updates/windows-beta/AnyPath-setup.exe", stable.origin));
    assert!(beta.socket().ends_with("/ws/releases/beta"));
    assert!(stable.socket().ends_with("/ws/releases"));
    assert_eq!(
        serde_json::to_string(&Source::Beta {}).unwrap(),
        r#"{"mode":"beta"}"#
    );
}
#[test]
fn channel_manifests() {
    let stable = example().resolve().unwrap().unwrap();
    let beta = stable.clone().beta();
    // Beta feed accepts beta and promoted stable releases from its own directory.
    for v in ["1.0.10-beta.1", "1.0.10"] {
        assert!(beta.validate_manifest(&manifest(v, beta.package(v))).is_ok(), "{v}");
        assert!(beta.validate_manifest(&manifest(v, stable.package(v))).is_err(), "{v}");
    }
    // The stable feed never offers a beta, even from its own directory.
    assert!(stable.validate_manifest(&manifest("1.0.10", stable.package("1.0.10"))).is_ok());
    assert!(
        stable
            .validate_manifest(&manifest("1.0.10-beta.1", stable.package("1.0.10-beta.1")))
            .is_err()
    );
    for v in ["1.0.10-rc.1", "1.0.10-beta.0", "1.0.10.1"] {
        assert!(beta.validate_manifest(&manifest(v, beta.package(v))).is_err(), "{v}");
    }
}
