//! Where this computer keeps the device key.
use crate::{DeviceKey, Result};

const UNREADABLE: &str = "无法读取系统安全存储，请解锁后重试";
const UNWRITABLE: &str = "无法把密钥存进系统安全存储";

fn hex(key: &[u8]) -> String {
    key.iter().map(|b| format!("{b:02x}")).collect()
}
fn unhex(text: &str) -> Option<[u8; 32]> {
    let text = text.trim();
    if text.len() != 64 || !text.is_ascii() {
        return None;
    }
    let mut key = [0; 32];
    for (i, b) in key.iter_mut().enumerate() {
        *b = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(key)
}

/// An entry of the Windows credential store, by its name.
#[cfg(windows)]
pub struct SystemKey(&'static str);
#[cfg(windows)]
impl Default for SystemKey {
    fn default() -> Self {
        Self("AnyPath/vault")
    }
}
#[cfg(windows)]
impl DeviceKey for SystemKey {
    fn read(&self) -> Result<Option<[u8; 32]>> {
        match crate::credentials::read(self.0) {
            Ok(None) => Ok(None),
            Ok(Some(text)) => unhex(&text).map(Some).ok_or(UNREADABLE.into()),
            Err(_) => Err(UNREADABLE.into()),
        }
    }
    fn write(&self, key: &[u8; 32]) -> Result<()> {
        crate::credentials::write(self.0, Some(&hex(key)))
            .then_some(())
            .ok_or(UNWRITABLE.into())
    }
}

/// The login keychain through the system's own tool. An entry made by this
/// app itself would ask again after every update until the app is signed with
/// a Developer ID, as macOS then takes each version for another app.
#[cfg(target_os = "macos")]
pub struct SystemKey(&'static str);
#[cfg(target_os = "macos")]
impl Default for SystemKey {
    fn default() -> Self {
        Self("org.anypath.vault")
    }
}
#[cfg(target_os = "macos")]
impl DeviceKey for SystemKey {
    fn read(&self) -> Result<Option<[u8; 32]>> {
        let out = std::process::Command::new("/usr/bin/security")
            .arg("find-generic-password")
            .args(["-s", self.0, "-a", "device", "-w"])
            .output()
            .map_err(|_| UNREADABLE)?;
        match out.status.code() {
            Some(0) => unhex(&String::from_utf8_lossy(&out.stdout))
                .map(Some)
                .ok_or(UNREADABLE.into()),
            Some(44) => Ok(None), // errSecItemNotFound
            _ => Err(UNREADABLE.into()),
        }
    }
    fn write(&self, key: &[u8; 32]) -> Result<()> {
        use std::{io::Write, process::*};
        // Through the input, as other programs can see arguments. The vault
        // reads the key back, for the tool may report success regardless.
        let mut tool = Command::new("/usr/bin/security")
            .arg("-i")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| UNWRITABLE)?;
        let line = format!(
            "add-generic-password -U -s {} -a device -w {}\n",
            self.0,
            hex(key)
        );
        let sent = tool.stdin.take().map(|mut i| i.write_all(line.as_bytes()));
        let done = tool.wait();
        match (sent, done) {
            (Some(Ok(())), Ok(s)) if s.success() => Ok(()),
            _ => Err(UNWRITABLE.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // Uses the real store of this computer, under a name of its own.
    #[test]
    fn keeps_the_key() {
        let name: &'static str = format!("anypath-test-{}", std::process::id()).leak();
        let store = SystemKey(name);
        assert_eq!(store.read().unwrap(), None);
        for key in [[7; 32], [0xa5; 32]] {
            store.write(&key).unwrap();
            assert_eq!(SystemKey(name).read().unwrap(), Some(key));
        }
        #[cfg(windows)]
        assert!(crate::credentials::write(name, None));
        #[cfg(target_os = "macos")]
        assert!(
            std::process::Command::new("/usr/bin/security")
                .args(["delete-generic-password", "-s", name])
                .output()
                .unwrap()
                .status
                .success()
        );
        assert_eq!(store.read().unwrap(), None);
    }
}
