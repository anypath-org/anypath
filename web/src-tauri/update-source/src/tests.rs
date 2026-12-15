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
    // Custom sources share one manifest and one signal across platforms.
    for target in Target::ALL {
        assert_eq!(
            feed.manifest(target),
            "https://updates.example.org:8443/updates/windows/latest.json"
        );
        assert_eq!(
            feed.socket(target),
            "wss://updates.example.org:8443/ws/releases"
        );
    }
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
    let mut data = json!({"version":"1.2.3","platforms":{"windows-x86_64":{"url":feed.package("1.2.3", Target::WindowsX64),"signature":signature(sig)}}});
    assert!(feed.validate_manifest(&data, Target::WindowsX64).is_ok());
    sig[2] = 9;
    data["platforms"]["windows-x86_64"]["signature"] = json!(signature(sig));
    assert!(feed.validate_manifest(&data, Target::WindowsX64).is_err());
    sig[2] = 3;
    data["platforms"]["windows-x86_64"]["signature"] = json!(signature(sig));
    data["platforms"]["windows-x86_64"]["url"] = json!("https://other.example.org/file.exe");
    assert!(feed.validate_manifest(&data, Target::WindowsX64).is_err());
}
#[test]
fn persisted_selection_and_corrupt_file() {
    let path = std::env::temp_dir().join(format!("ap-source-{}.json", std::process::id()));
    assert_eq!(Source::load(&path), Ok(Source::default()));
    for choice in [
        example(),
        Source::Disabled {},
        Source::Beta {},
        Source::default(),
    ] {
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
    assert_eq!(config["endpoints"][0], feed.combined());
    // The official source publishes every platform on its own.
    let mut seen = std::collections::HashSet::new();
    for target in Target::ALL {
        let manifest = feed.manifest(target);
        assert_eq!(
            manifest,
            format!("{}/updates/windows/{}.json", feed.origin, target.key())
        );
        assert!(seen.insert(manifest));
        assert!(feed.socket(target).ends_with(&format!("/ws/releases/{}", target.key())));
    }
    assert!(feed.authority().ends_with(":443"));
    assert_eq!(config["requireSignedVersion"], true);
}

#[test]
#[ignore = "requires a published manifest for this distribution"]
fn published_manifest_matches_channel() {
    let raw = fs::read(std::env::var("ANYPATH_TEST_MANIFEST").unwrap()).unwrap();
    let data = serde_json::from_slice(&raw).unwrap();
    let feed = Source::default().resolve().unwrap().unwrap();
    feed.validate_manifest(&data, Target::WindowsX64).unwrap();
    for target in Target::ALL {
        if data["platforms"].get(target.key()).is_some() {
            feed.validate_manifest(&data, target).unwrap();
        }
    }
    let mirror = Source::Custom {
        server: feed.origin,
        pubkey: feed.pubkey,
    }
    .resolve()
    .unwrap()
    .unwrap();
    mirror.validate_manifest(&data, Target::WindowsX64).unwrap();
    // The beta feed may serve a promoted stable release from its own directory.
    if let Ok(path) = std::env::var("ANYPATH_TEST_BETA_MANIFEST") {
        let beta: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        let channel = (Source::Beta {}).resolve().unwrap().unwrap();
        channel
            .validate_manifest(&beta, Target::WindowsX64)
            .unwrap();
        let stable = Source::default().resolve().unwrap().unwrap();
        assert!(stable.validate_manifest(&beta, Target::WindowsX64).is_err());
        assert!(
            channel
                .validate_manifest(&data, Target::WindowsX64)
                .is_err()
        );
    }
    assert!(
        example()
            .resolve()
            .unwrap()
            .unwrap()
            .validate_manifest(&data, Target::WindowsX64)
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
        beta.combined(),
        format!("{}/updates/windows-beta/latest.json", stable.origin)
    );
    assert_eq!(
        beta.manifest(Target::MacArm64),
        format!("{}/updates/windows-beta/darwin-aarch64.json", stable.origin)
    );
    assert_eq!(
        beta.package("1.0.10-beta.1", Target::WindowsX64),
        format!(
            "{}/updates/windows-beta/AnyPath_1.0.10-beta.1_x64-setup.exe",
            stable.origin
        )
    );
    assert_eq!(
        beta.installer(),
        format!("{}/updates/windows-beta/AnyPath-setup.exe", stable.origin)
    );
    assert!(beta.socket(Target::MacArm64).ends_with("/ws/releases/beta/darwin-aarch64"));
    assert!(stable.socket(Target::WindowsX64).ends_with("/ws/releases/windows-x86_64"));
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
        assert!(
            beta.validate_manifest(
                &manifest(v, beta.package(v, Target::WindowsX64)),
                Target::WindowsX64
            )
            .is_ok(),
            "{v}"
        );
        assert!(
            beta.validate_manifest(
                &manifest(v, stable.package(v, Target::WindowsX64)),
                Target::WindowsX64
            )
            .is_err(),
            "{v}"
        );
    }
    // The stable feed never offers a beta, even from its own directory.
    assert!(
        stable
            .validate_manifest(
                &manifest("1.0.10", stable.package("1.0.10", Target::WindowsX64)),
                Target::WindowsX64
            )
            .is_ok()
    );
    assert!(
        stable
            .validate_manifest(
                &manifest(
                    "1.0.10-beta.1",
                    stable.package("1.0.10-beta.1", Target::WindowsX64)
                ),
                Target::WindowsX64
            )
            .is_err()
    );
    for v in ["1.0.10-rc.1", "1.0.10-beta.0", "1.0.10.1"] {
        assert!(
            beta.validate_manifest(
                &manifest(v, beta.package(v, Target::WindowsX64)),
                Target::WindowsX64
            )
            .is_err(),
            "{v}"
        );
    }
}

// Throwaway Tauri key; only the public half and one signature are kept.
const FIXTURE_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDI3RENCNUFGOTE2NUZCRjUKUldUMSsyV1JyN1hjSjF1Qk9veGRsUXRjL2ZBUXoyLzVETk9JM0ptR0h1K0RjZWk2cWZVb010UDEK";
const FIXTURE_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUMSsyV1JyN1hjSitIQ05ONjMyWlFqdnFvYUVoaWVHa1FDVmVGZHdmc3NaczVQWmFHL0ZWWFFNRnp0a3loc2hSeWdscER2RjU5bkpGZXRJUEJacGdKMWc3azBXQ3ExL2dVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MjM3Mjc5CWZpbGU6cGtnLmJpbgl2ZXJzaW9uOjEuMi4zCnloK3RqbzRld08vNmNBbmZqNkdtV2pMYVhWcUlMZFdaRmR4bHhzSlFRUVlpN0VKdElJUmxuekd6MnE0eUMxREg0M3MxZGh6anlrNG4yaUVXWUYyakFBPT0K";
const FIXTURE: &[u8] = b"anypath-test-payload\n";

#[test]
fn package_signature() {
    let feed = Source::Custom {
        server: "https://updates.example.org".into(),
        pubkey: FIXTURE_KEY.into(),
    }
    .resolve()
    .unwrap()
    .unwrap();
    assert_eq!(feed.verify_package(FIXTURE, FIXTURE_SIG, "1.2.3"), Ok(()));
    assert!(feed.verify_package(FIXTURE, FIXTURE_SIG, "1.2.4").is_err());
    assert!(
        feed.verify_package(b"tampered\n", FIXTURE_SIG, "1.2.3")
            .is_err()
    );
    assert!(feed.verify_package(FIXTURE, "bad", "1.2.3").is_err());
    let other = example().resolve().unwrap().unwrap();
    assert!(other.verify_package(FIXTURE, FIXTURE_SIG, "1.2.3").is_err());
}

#[test]
fn platform_packages() {
    let keys: Vec<_> = Target::ALL
        .iter()
        .map(|t| (t.key(), t.file("1.0.10")))
        .collect();
    assert_eq!(
        keys,
        [
            ("windows-x86_64", "AnyPath_1.0.10_x64-setup.exe".to_string()),
            ("windows-aarch64", "AnyPath-1.0.10-Windows-arm64.exe".into()),
            (
                "darwin-x86_64",
                "AnyPath-1.0.10-macOS-x64.app.tar.gz".into()
            ),
            (
                "darwin-aarch64",
                "AnyPath-1.0.10-macOS-arm64.app.tar.gz".into()
            ),
            (
                "linux-x86_64-appimage",
                "AnyPath-1.0.10-Linux-x64.AppImage".into()
            ),
            (
                "linux-aarch64-appimage",
                "AnyPath-1.0.10-Linux-arm64.AppImage".into()
            ),
            ("android-aarch64", "AnyPath-1.0.10-Android-arm64.apk".into()),
        ]
    );
    let stable = example().resolve().unwrap().unwrap();
    let beta = stable.clone().beta();
    assert_eq!(
        beta.package("1.0.10", Target::MacArm64),
        "https://updates.example.org:8443/updates/windows-beta/AnyPath-1.0.10-macOS-arm64.app.tar.gz"
    );
    let full = |feed: &Feed, v: &str| {
        let platforms: serde_json::Map<_, _> = Target::ALL
            .iter()
            .map(|t| {
                (
                    t.key().to_string(),
                    json!({"url": feed.package(v, *t), "signature": signed(v)}),
                )
            })
            .collect();
        json!({"version": v, "platforms": platforms})
    };
    let data = full(&stable, "1.0.10");
    for target in Target::ALL {
        assert_eq!(
            stable.validate_manifest(&data, target),
            Ok(()),
            "{target:?}"
        );
        assert!(beta.validate_manifest(&data, target).is_err(), "{target:?}");
    }
    // Each platform only accepts its own package.
    let mut swapped = data.clone();
    swapped["platforms"]["darwin-aarch64"]["url"] = json!(stable.package("1.0.10", Target::MacX64));
    assert!(
        stable
            .validate_manifest(&swapped, Target::MacArm64)
            .is_err()
    );
    assert_eq!(stable.validate_manifest(&swapped, Target::MacX64), Ok(()));
    // Older manifests only carry Windows x64.
    let old = manifest("1.0.10", stable.package("1.0.10", Target::WindowsX64));
    assert_eq!(stable.validate_manifest(&old, Target::WindowsX64), Ok(()));
    assert!(
        stable
            .validate_manifest(&old, Target::AndroidArm64)
            .is_err()
    );
}

#[test]
fn build_target() {
    let expected = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => Some(Target::WindowsX64),
        ("windows", "aarch64") => Some(Target::WindowsArm64),
        ("macos", "x86_64") => Some(Target::MacX64),
        ("macos", "aarch64") => Some(Target::MacArm64),
        ("linux", "x86_64") => Some(Target::LinuxX64),
        ("linux", "aarch64") => Some(Target::LinuxArm64),
        ("android", "aarch64") => Some(Target::AndroidArm64),
        _ => None,
    };
    assert_eq!(Target::current(), expected);
}
