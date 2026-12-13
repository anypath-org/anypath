use super::*;
use serde_json::json;

#[test]
fn corrupted_package_cannot_replace_program() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("existing");
    fs::write(&file, b"old").unwrap();
    assert!(artifact::install(&file, artifact::current().unwrap(), b"invalid").is_err());
    assert_eq!(fs::read(file).unwrap(), b"old");
}

#[test]
fn reject_overlap_and_invalid_paths() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("app");
    fs::create_dir(&root).unwrap();
    assert!(folder_path(&root, &root).is_err());
    assert!(folder_path(&root, dir.path()).is_err());
    assert!(folder_path(&root, Path::new("../escape")).is_err());
    #[cfg(unix)]
    {
        let alias = dir.path().join("alias");
        std::os::unix::fs::symlink(&root, &alias).unwrap();
        assert!(folder_path(&root, &alias).is_err());
    }
}

#[test]
#[ignore = "下载或读取已验签的官方归档，仅在临时目录执行"]
fn portable_lifecycle() {
    let tmp = tempfile::tempdir().unwrap();
    let app = tmp.path().join("app");
    let data = tmp.path().join("files");
    fs::create_dir(&data).unwrap();
    fs::write(data.join("keep.txt"), "safe").unwrap();
    let mut engine = Engine::new(&app);
    assert_eq!(engine.run(Action::Status).unwrap()["running"], false);
    let start = engine.run(Action::Start).unwrap();
    let id = start["id"].as_str().unwrap().to_string();
    assert!(id.len() > 50);
    assert_eq!(start["folders"], json!([]));
    engine.run(Action::Stop).unwrap();
    assert!(engine.binary().is_file());
    assert_eq!(engine.run(Action::Start).unwrap()["id"], id);
    engine.run(Action::Remove { purge: false }).unwrap();
    assert!(!engine.binary().exists());
    assert!(!engine.root.join("cache").exists());
    assert_eq!(engine.run(Action::Start).unwrap()["id"], id);
    engine.run(Action::Remove { purge: true }).unwrap();
    assert!(!engine.root.join("identity").exists());
    assert_eq!(fs::read_to_string(data.join("keep.txt")).unwrap(), "safe");
}

#[test]
#[ignore = "两台临时设备，只在本地回环运行"]
fn paired_folders() {
    let tmp = tempfile::tempdir().unwrap();
    let mut left = Engine::new(&tmp.path().join("left"));
    let mut right = Engine::new(&tmp.path().join("right"));
    let a = left.run(Action::Start).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let b = right.run(Action::Start).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let path = tmp.path().join("documents");
    fs::create_dir(&path).unwrap();
    fs::write(
        path.join("readme.sync-conflict-20060102-130000-ABCDEFG.txt"),
        b"copy",
    )
    .unwrap();
    let add = || Action::Add {
        peer: b.clone(),
        folder: "docs".into(),
        path: path.clone(),
        mode: "sendonly".into(),
    };
    assert!(left.run(add()).is_err());
    left.run(Action::Pair {
        peer: b.clone(),
        name: "right".into(),
    })
    .unwrap();
    right
        .run(Action::Pair {
            peer: a.clone(),
            name: "left".into(),
        })
        .unwrap();
    let dest = tmp.path().join("dest");
    fs::create_dir(&dest).unwrap();
    fs::write(path.join("owned.txt"), b"original").unwrap();
    right
        .run(Action::Add {
            peer: a,
            folder: "docs".into(),
            path: dest.clone(),
            mode: "receiveonly".into(),
        })
        .unwrap();
    left.session
        .as_ref()
        .unwrap()
        .api
        .connect(&b, &right.session.as_ref().unwrap().api);
    let state = left.run(add()).unwrap();
    assert_eq!(state["folders"][0]["mode"], "sendonly");
    assert!(left.run(add()).is_err());
    for _ in 0..45 {
        if dest.join("owned.txt").exists() {
            break;
        }
        thread::sleep(Duration::from_secs(1));
    }
    assert_eq!(fs::read(dest.join("owned.txt")).unwrap(), b"original");
    let progress = right.run(Action::Status).unwrap();
    assert!(progress["folders"][0]["state"].is_string());
    assert!(progress["received"].as_u64().unwrap() > 0);
    assert_eq!(progress["peers"][0]["online"], true);
    let state = left
        .run(Action::Pause {
            folder: "docs".into(),
            paused: true,
        })
        .unwrap();
    assert_eq!(state["folders"][0]["paused"], true);
    let state = left
        .run(Action::Pause {
            folder: "docs".into(),
            paused: false,
        })
        .unwrap();
    assert_eq!(state["folders"][0]["paused"], false);
    let conflicts = left
        .run(Action::Conflicts {
            folder: "docs".into(),
        })
        .unwrap();
    assert_eq!(conflicts["files"].as_array().unwrap().len(), 1);
    left.run(Action::Remove { purge: true }).unwrap();
    assert_eq!(fs::read(path.join("owned.txt")).unwrap(), b"original");
    assert!(
        path.join("readme.sync-conflict-20060102-130000-ABCDEFG.txt")
            .is_file()
    );
}
