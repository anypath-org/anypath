use crate::{Result, seal};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct File {
    anypath: String,
    version: u32,
    plugin: String,
    kdf: String,
    memory: u32, // KiB
    passes: u32,
    salt: String,
    data: String,
}
const KIND: &str = "plugin-backup";

fn derive(password: &str, salt: &[u8], memory: u32, passes: u32) -> Option<[u8; 32]> {
    let mut key = [0; 32];
    let params = Params::new(memory, passes, 1, Some(32)).ok()?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .ok()?;
    Some(key)
}
/// A file of a plugin's text that opens with the password alone.
pub fn backup(plugin: &str, text: &str, password: &str) -> Result<String> {
    if password.chars().count() < 8 {
        return Err("密码至少 8 个字符".into());
    }
    let salt = seal::random::<16>()?;
    let (memory, passes) = (64 * 1024, 3);
    let key = derive(password, &salt, memory, passes).ok_or("加密失败")?;
    let file = File {
        anypath: KIND.into(),
        version: 1,
        plugin: plugin.into(),
        kdf: "argon2id".into(),
        memory,
        passes,
        salt: STANDARD.encode(salt),
        data: STANDARD.encode(seal::encrypt(&key, plugin, text)?),
    };
    Ok(serde_json::to_string_pretty(&file).expect("plain data") + "\n")
}
pub fn restore(plugin: &str, file: &str, password: &str) -> Result<String> {
    let invalid = || "这不是 AnyPath 导出的加密备份".to_string();
    let f: File = serde_json::from_str(file).map_err(|_| invalid())?;
    if f.anypath != KIND {
        return Err(invalid());
    }
    if f.version != 1 || f.kdf != "argon2id" {
        return Err("备份来自更新的版本，请先更新 AnyPath".into());
    }
    if f.plugin != plugin {
        return Err("这是另一个插件的备份".into());
    }
    // A made-up file must not take all the memory or run for minutes.
    if f.memory > 256 * 1024 || f.passes > 10 {
        return Err(invalid());
    }
    let salt = STANDARD.decode(&f.salt).map_err(|_| invalid())?;
    let data = STANDARD.decode(&f.data).map_err(|_| invalid())?;
    let key = derive(password, &salt, f.memory, f.passes).ok_or_else(invalid)?;
    seal::decrypt(&key, plugin, &data).ok_or("密码不对，或备份文件已损坏".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backups() {
        assert!(backup("x", "文字", "1234567").is_err());
        let file = backup("x", "文字", "一二三四五六七八").unwrap();
        assert!(!file.contains("文字"));
        assert_eq!(restore("x", &file, "一二三四五六七八").unwrap(), "文字");
        assert!(
            restore("x", &file, "12345678")
                .unwrap_err()
                .contains("密码不对")
        );
        assert!(
            restore("y", &file, "一二三四五六七八")
                .unwrap_err()
                .contains("另一个")
        );
        assert!(restore("x", "{}", "12345678").unwrap_err().contains("不是"));
        assert!(restore("x", &file.replace("65536", "4000000000"), "12345678").is_err());
    }
}
