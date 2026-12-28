use crate::{Result, seal, synckey};
use ring::digest;
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

/// Where the key of this device is kept.
pub trait DeviceKey: Send + Sync {
    /// None only when there certainly is no key; an error when that is unknown.
    fn read(&self) -> Result<Option<[u8; 32]>>;
    fn write(&self, key: &[u8; 32]) -> Result<()>;
}
/// A file only this user can read, where the system offers nothing better.
pub struct FileKey(pub PathBuf);
impl DeviceKey for FileKey {
    fn read(&self) -> Result<Option<[u8; 32]>> {
        match fs::read(&self.0) {
            Ok(b) => b.try_into().map(Some).map_err(|_| LOST.into()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(LOST.into()),
        }
    }
    fn write(&self, key: &[u8; 32]) -> Result<()> {
        replace(&self.0, key).map_err(|_| UNSAVED.into())
    }
}

const LOST: &str = "本机加密保存的数据打不开：系统安全存储里的密钥不在了或无法读取";
const UNSAVED: &str = "无法写入本机加密数据，请检查磁盘空间";
const NO_KEY: &str = "这台设备还没有同步密钥";
// No plugin can have this name.
const KEYS: &str = "#sync-keys";
// Former keys still open what was sealed with them.
const KEPT: usize = 8;

fn hash(text: &str) -> String {
    digest::digest(&digest::SHA256, text.as_bytes())
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
// Replaces a file as a whole, once it is on the disk.
fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path.parent().expect("a file in a directory"))?;
    let temp = path.with_extension("tmp");
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&temp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(temp, path)
}

/// A text from the space server. One sealed with a former key should be
/// sealed again.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Opened {
    pub text: String,
    pub current: bool,
}

/// Encrypted texts by scope (an account of a space) and name (a plugin).
pub struct Vault {
    dir: PathBuf,
    device: Box<dyn DeviceKey>,
    known: Mutex<Option<[u8; 32]>>,
}
impl Vault {
    pub fn new(dir: PathBuf, device: Box<dyn DeviceKey>) -> Self {
        Self {
            dir,
            device,
            known: Mutex::new(None),
        }
    }
    fn file(&self, scope: &str, name: &str) -> PathBuf {
        self.dir.join(hash(scope)).join(hash(name))
    }
    fn key(&self, known: &mut Option<[u8; 32]>) -> Result<Option<[u8; 32]>> {
        if known.is_none() {
            *known = self.device.read()?;
        }
        Ok(*known)
    }
    fn load(
        &self,
        known: &mut Option<[u8; 32]>,
        scope: &str,
        name: &str,
    ) -> Result<Option<String>> {
        let sealed = match fs::read(self.file(scope, name)) {
            Ok(b) => b,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("无法读取本机加密数据".into()),
        };
        self.key(known)?
            .and_then(|key| seal::decrypt(&key, &format!("{scope}\n{name}"), &sealed))
            .map(Some)
            .ok_or(LOST.into())
    }
    fn save(
        &self,
        known: &mut Option<[u8; 32]>,
        scope: &str,
        name: &str,
        text: &str,
    ) -> Result<()> {
        let key = match self.key(known)? {
            Some(key) => key,
            None => {
                let key = seal::random::<32>()?;
                self.device.write(&key)?;
                // Nothing is encrypted with a key that would not come back.
                if self.device.read()? != Some(key) {
                    return Err("无法把密钥存进系统安全存储".into());
                }
                *known = Some(key);
                key
            }
        };
        let path = self.file(scope, name);
        // One that does not open stays aside rather than being replaced.
        if path.exists() && self.load(known, scope, name).is_err() {
            fs::rename(&path, path.with_extension("lost")).map_err(|_| UNSAVED)?;
        }
        let sealed = seal::encrypt(&key, &format!("{scope}\n{name}"), text)?;
        replace(&path, &sealed).map_err(|_| UNSAVED.into())
    }

    pub fn get(&self, scope: &str, name: &str) -> Result<Option<String>> {
        self.load(&mut self.known.lock().unwrap(), scope, name)
    }
    pub fn set(&self, scope: &str, name: &str, text: &str) -> Result<()> {
        self.save(&mut self.known.lock().unwrap(), scope, name, text)
    }
    /// Whether a plugin keeps anything here.
    pub fn has(&self, scope: &str, name: &str) -> bool {
        self.file(scope, name).exists()
    }
    /// Drops what one plugin keeps, or all of the scope with its sync keys.
    pub fn forget(&self, scope: &str, name: Option<&str>) -> Result<()> {
        let _held = self.known.lock().unwrap();
        let done = match name {
            Some(name) => {
                let path = self.file(scope, name);
                let _ = fs::remove_file(path.with_extension("lost"));
                fs::remove_file(path)
            }
            None => fs::remove_dir_all(self.dir.join(hash(scope))),
        };
        match done {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err("无法删除本机加密数据".into()),
            _ => Ok(()),
        }
    }

    fn keys(&self, known: &mut Option<[u8; 32]>, scope: &str) -> Result<Vec<[u8; 16]>> {
        let text = self.load(known, scope, KEYS)?.unwrap_or_default();
        text.lines().map(synckey::parse).collect()
    }
    fn keep(
        &self,
        known: &mut Option<[u8; 32]>,
        scope: &str,
        key: [u8; 16],
        old: Vec<[u8; 16]>,
    ) -> Result<()> {
        let mut all = vec![key];
        all.extend(old.into_iter().filter(|k| *k != key));
        all.truncate(KEPT);
        let text: Vec<_> = all.iter().map(synckey::format).collect();
        self.save(known, scope, KEYS, &text.join("\n"))
    }
    /// The sync key of this account, to show it to the user.
    pub fn sync_key(&self, scope: &str) -> Result<Option<String>> {
        let known = &mut self.known.lock().unwrap();
        Ok(self.keys(known, scope)?.first().map(synckey::format))
    }
    /// Takes a key as the current one.
    pub fn use_key(&self, scope: &str, text: &str) -> Result<()> {
        let key = synckey::parse(text)?;
        let known = &mut self.known.lock().unwrap();
        // Typed again after the device key was lost.
        let old = self.keys(known, scope).unwrap_or_default();
        self.keep(known, scope, key, old)
    }
    /// Whether this device has the key of the account's mark, which then is
    /// the current one.
    pub fn follows(&self, scope: &str, mark: &str) -> Result<bool> {
        let known = &mut self.known.lock().unwrap();
        let keys = self.keys(known, scope)?;
        match keys.iter().position(|k| synckey::opens(k, mark)) {
            None => Ok(false),
            Some(0) => Ok(true),
            Some(i) => self.keep(known, scope, keys[i], keys).map(|_| true),
        }
    }
    /// Seals a plugin's text for the space server.
    pub fn seal(&self, scope: &str, name: &str, text: &str) -> Result<String> {
        let keys = self.keys(&mut self.known.lock().unwrap(), scope)?;
        seal::seal(keys.first().ok_or(NO_KEY)?, name, text)
    }
    /// None when no key of this device opens it, or it is another plugin's.
    pub fn open(&self, scope: &str, name: &str, sealed: &str) -> Result<Option<Opened>> {
        let keys = self.keys(&mut self.known.lock().unwrap(), scope)?;
        Ok(keys.iter().enumerate().find_map(|(i, k)| {
            seal::open(k, name, sealed).map(|text| Opened {
                text,
                current: i == 0,
            })
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fresh;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNT: AtomicU32 = AtomicU32::new(0);
    struct Dir(PathBuf);
    impl Dir {
        fn new() -> Self {
            let n = COUNT.fetch_add(1, Ordering::Relaxed);
            Self(std::env::temp_dir().join(format!("anypath-vault-{}-{n}", std::process::id())))
        }
        fn vault(&self) -> Vault {
            Vault::new(
                self.0.join("data"),
                Box::new(FileKey(self.0.join("device.key"))),
            )
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn keeps_texts() {
        let dir = Dir::new();
        let v = dir.vault();
        assert_eq!(v.get("a", "x").unwrap(), None);
        assert!(!v.has("a", "x"));
        v.set("a", "x", "一二三").unwrap();
        v.set("a", "y", "").unwrap();
        // Another start of the client.
        let v = dir.vault();
        assert_eq!(v.get("a", "x").unwrap().unwrap(), "一二三");
        assert_eq!(v.get("a", "y").unwrap().unwrap(), "");
        assert_eq!(v.get("b", "x").unwrap(), None);
        let raw = fs::read(v.file("a", "x")).unwrap();
        assert!(!raw.windows(3).any(|w| w == "一".as_bytes()));
        // A file moved to another plugin or account does not open.
        fs::copy(v.file("a", "x"), v.file("a", "z")).unwrap();
        assert!(v.get("a", "z").is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for f in [v.file("a", "x"), dir.0.join("device.key")] {
                assert_eq!(fs::metadata(f).unwrap().permissions().mode() & 0o777, 0o600);
            }
        }
        v.forget("a", Some("x")).unwrap();
        v.forget("a", Some("x")).unwrap();
        assert_eq!(v.get("a", "x").unwrap(), None);
        v.forget("a", None).unwrap();
        assert!(!v.has("a", "y"));
        v.forget("a", None).unwrap();
    }
    #[test]
    fn lost_device_key() {
        let dir = Dir::new();
        dir.vault().set("a", "x", "旧").unwrap();
        fs::remove_file(dir.0.join("device.key")).unwrap();
        let v = dir.vault();
        assert!(v.get("a", "x").unwrap_err().contains("打不开"));
        v.set("a", "x", "新").unwrap();
        assert_eq!(v.get("a", "x").unwrap().unwrap(), "新");
        assert!(v.file("a", "x").with_extension("lost").exists());
        // A damaged key file is not taken for a missing one.
        fs::write(dir.0.join("device.key"), "short").unwrap();
        let v = dir.vault();
        assert!(v.get("a", "x").is_err());
        assert!(v.set("a", "x", "丢").is_err());
    }
    fn opened(text: &str, current: bool) -> Option<Opened> {
        Some(Opened {
            text: text.into(),
            current,
        })
    }
    #[test]
    fn seals() {
        let (one, two) = (Dir::new(), Dir::new());
        let (a, b) = (one.vault(), two.vault());
        assert_eq!(a.sync_key("s").unwrap(), None);
        assert!(a.seal("s", "x", "文字").unwrap_err().contains("还没有"));
        let k = fresh().unwrap();
        assert!(!a.follows("s", &k.mark).unwrap());
        a.use_key("s", &k.key).unwrap();
        assert!(a.follows("s", &k.mark).unwrap());
        assert_eq!(a.sync_key("s").unwrap().unwrap(), k.key);
        let text = a.seal("s", "x", "文字").unwrap();
        assert_ne!(text, a.seal("s", "x", "文字").unwrap());
        assert_eq!(b.open("s", "x", &text).unwrap(), None);
        b.use_key("s", &k.key.to_lowercase()).unwrap();
        assert_eq!(b.open("s", "x", &text).unwrap(), opened("文字", true));
        assert_eq!(b.open("s", "y", &text).unwrap(), None, "another plugin");
        assert_eq!(b.open("t", "x", &text).unwrap(), None, "another account");
        for bad in ["", "1.AAAA", "2.", "2.???", &text[..text.len() - 8]] {
            assert_eq!(b.open("s", "x", bad).unwrap(), None);
        }
        // A new key opens nothing for devices without it; this one still
        // reads what the former sealed.
        let n = fresh().unwrap();
        a.use_key("s", &n.key).unwrap();
        assert_eq!(a.open("s", "x", &text).unwrap(), opened("文字", false));
        let text = a.seal("s", "x", "新").unwrap();
        assert_eq!(b.open("s", "x", &text).unwrap(), None);
        assert!(!b.follows("s", &n.mark).unwrap());
        b.use_key("s", &n.key).unwrap();
        assert_eq!(b.open("s", "x", &text).unwrap(), opened("新", true));
        // The mark decides which of the known keys is current.
        assert!(b.follows("s", &k.mark).unwrap());
        assert_eq!(b.sync_key("s").unwrap().unwrap(), k.key);
        a.forget("s", None).unwrap();
        assert_eq!(a.sync_key("s").unwrap(), None);
    }
}
