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
    let feed = cfg.resolve(true).unwrap().unwrap();
    assert_eq!(
        feed.manifest(),
        "https://updates.example.org:8443/updates/windows/community/latest.json"
    );
    assert_eq!(
        feed.socket(),
        "wss://updates.example.org:8443/ws/releases?channel=community"
    );
    assert_eq!(feed.authority(), "updates.example.org:8443");
    assert_eq!(
        cfg.resolve(false).unwrap().unwrap().socket(),
        "wss://updates.example.org:8443/ws/releases"
    );
    assert!((Source::Disabled {}).resolve(true).unwrap().is_none());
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
            .resolve(true)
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
            .resolve(true)
            .is_err()
        );
    }
}
#[test]
fn release_binding() {
    let feed = example().resolve(true).unwrap().unwrap();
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
    for choice in [example(), Source::Disabled {}, Source::default()] {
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
        assert!(Source::default().resolve(community()).is_err());
        return;
    }
    let feed = Source::default().resolve(community()).unwrap().unwrap();
    assert_eq!(config["endpoints"][0], feed.manifest());
    assert!(feed.authority().ends_with(":443"));
    assert_eq!(config["requireSignedVersion"], true);
}

#[test]
#[ignore = "requires a published manifest for this distribution"]
fn published_manifest_matches_channel() {
    let raw = fs::read(std::env::var("ANYPATH_TEST_MANIFEST").unwrap()).unwrap();
    let data = serde_json::from_slice(&raw).unwrap();
    let feed = Source::default().resolve(community()).unwrap().unwrap();
    feed.validate_manifest(&data).unwrap();
    let mirror = Source::Custom {
        server: feed.origin,
        pubkey: feed.pubkey,
    }
    .resolve(community())
    .unwrap()
    .unwrap();
    mirror.validate_manifest(&data).unwrap();
    assert!(
        example()
            .resolve(community())
            .unwrap()
            .unwrap()
            .validate_manifest(&data)
            .is_err()
    );
}
