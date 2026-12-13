// Only native, compile-time descriptors can select a component.
use super::Result;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{Cursor, Read, Write},
    path::Path,
    time::Duration,
};

#[derive(serde::Deserialize)]
pub struct Artifact {
    pub version: String,
    asset: String,
    entry: String,
    archive: String,
    binary: String,
}

pub fn current() -> Result<Artifact> {
    let arch = match std::env::consts::ARCH {
        "x86_64" => "amd64",
        "aarch64" => "arm64",
        _ => return Err("暂不支持此架构"),
    };
    let key = format!("{}-{arch}", std::env::consts::OS);
    serde_json::from_str::<HashMap<String, Artifact>>(include_str!("../syncthing.json"))
        .map_err(|_| "组件目录无效")?
        .remove(&key)
        .ok_or("暂不支持此系统")
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn read(reader: impl Read) -> Result<Vec<u8>> {
    let mut buf = Vec::new();
    reader
        .take(64 * 1024 * 1024)
        .read_to_end(&mut buf)
        .map_err(|_| "读取组件失败")?;
    Ok(buf)
}

fn extract(a: &Artifact, data: &[u8]) -> Result<Vec<u8>> {
    let invalid = "组件格式无效";
    if a.asset.ends_with(".zip") {
        let mut zip = zip::ZipArchive::new(Cursor::new(data)).map_err(|_| invalid)?;
        return read(zip.by_name(&a.entry).map_err(|_| invalid)?);
    }
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(data));
    for item in tar.entries().map_err(|_| invalid)? {
        let item = item.map_err(|_| invalid)?;
        if item.path_bytes().as_ref() == a.entry.as_bytes() && item.header().entry_type().is_file()
        {
            return read(item);
        }
    }
    Err(invalid)
}

pub fn install(file: &Path, a: Artifact, bytes: &[u8]) -> Result<()> {
    if digest(bytes) != a.archive {
        return Err("组件归档校验失败");
    }
    let binary = extract(&a, bytes)?;
    if digest(&binary) != a.binary {
        return Err("组件程序校验失败");
    }
    let err = "无法写入组件，请检查磁盘权限和空间";
    let mut tmp = tempfile::NamedTempFile::new_in(file.parent().ok_or(err)?).map_err(|_| err)?;
    tmp.write_all(&binary).map_err(|_| err)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tmp.as_file()
            .set_permissions(fs::Permissions::from_mode(0o700))
            .map_err(|_| err)?;
    }
    tmp.persist(file).map_err(|_| err)?;
    Ok(())
}

pub fn ensure(file: &Path, proxy: Option<&str>) -> Result<()> {
    let a = current()?;
    if let Ok(f) = fs::File::open(file)
        && digest(&read(f)?) == a.binary
    {
        return Ok(());
    }
    #[cfg(test)]
    if let Some(dir) = std::env::var_os("ANYPATH_TEST_ARCHIVES") {
        let bytes = fs::read(Path::new(&dir).join(&a.asset)).map_err(|_| "测试归档缺失")?;
        return install(file, a, &bytes);
    }
    let mut builder = reqwest::blocking::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(90));
    if let Some(url) = proxy {
        builder = builder.proxy(reqwest::Proxy::all(url).map_err(|_| "代理地址无效")?);
    }
    let url = format!(
        "https://github.com/syncthing/syncthing/releases/download/{}/{}",
        a.version, a.asset
    );
    let response = builder
        .build()
        .and_then(|c| c.get(url).send())
        .and_then(|r| r.error_for_status())
        .map_err(|_| "下载 Syncthing 失败，请检查 GitHub 连接或代理后重试")?;
    install(file, a, &read(response)?)
}

#[test]
fn catalog_is_complete() {
    let catalog: HashMap<String, Artifact> =
        serde_json::from_str(include_str!("../syncthing.json")).unwrap();
    for os in ["linux", "macos", "windows"] {
        for arch in ["amd64", "arm64"] {
            let a = &catalog[&format!("{os}-{arch}")];
            assert!(
                a.asset
                    .starts_with(&format!("syncthing-{os}-{arch}-{}.", a.version))
            );
            assert_eq!(a.binary.len(), 64);
            assert_eq!(a.archive.len(), 64);
            assert!(a.entry.ends_with(if os == "windows" {
                "/syncthing.exe"
            } else {
                "/syncthing"
            }));
        }
    }
    // Check foreign binaries without executing them when a maintainer supplies the archives.
    if let Some(dir) = std::env::var_os("ANYPATH_TEST_ARCHIVES") {
        let tmp = tempfile::tempdir().unwrap();
        for a in catalog.into_values() {
            let file = Path::new(&dir).join(&a.asset);
            let data = fs::read(file).unwrap();
            install(&tmp.path().join("component"), a, &data).unwrap();
        }
    }
}
