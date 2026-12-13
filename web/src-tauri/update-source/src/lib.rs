use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};
use url::Url;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub enum Source {
    Official {},
    Custom { server: String, pubkey: String },
    Disabled {},
}

#[derive(Clone, Debug)]
pub struct Feed {
    pub origin: String,
    pub pubkey: String,
    community: bool,
    id: [u8; 8],
}

const BAD_HOST: &str = "请填写 HTTPS 服务根地址，不含账号、路径或参数";
const BAD_KEY: &str = "请填写发行者提供的 Tauri .pub 公钥";
fn decode(value: &str) -> Option<String> {
    let bytes = BASE64_STANDARD.decode(value).ok()?;
    String::from_utf8(bytes).ok()
}
// Minisign wire format starts with the algorithm and the 8-byte key ID.
// This is only a setup diagnostic. The updater verifies the full signatures.
fn key_id(text: &str) -> Option<[u8; 8]> {
    let bytes = BASE64_STANDARD.decode(text.lines().nth(1)?).ok()?;
    bytes.get(2..10)?.try_into().ok()
}

pub fn official() -> &'static serde_json::Value {
    static CONFIG: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    &CONFIG.get_or_init(|| {
        serde_json::from_str(include_str!("../../tauri.windows.conf.json")).unwrap()
    })["plugins"]["updater"]
}
pub fn community() -> bool {
    official()["endpoints"][0]
        .as_str()
        .is_some_and(|s| s.ends_with("/updates/windows/community/latest.json"))
}
impl Source {
    pub fn load(path: &Path) -> Result<Self, &'static str> {
        match fs::read(path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "更新配置损坏，请重新选择来源"),
            Err(_) => Err("无法读取更新配置，请重新选择来源"),
        }
    }
    pub fn save(&self, path: &Path) -> Result<(), &'static str> {
        let tmp = path.with_extension("tmp");
        let persist = || -> std::io::Result<()> {
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(&tmp, serde_json::to_vec(self)?)?;
            fs::rename(&tmp, path)
        };
        persist().map_err(|_| "无法保存更新来源，原配置未更改")
    }
    pub fn resolve(&self, community: bool) -> Result<Option<Feed>, &'static str> {
        let (server, pubkey) = match self {
            Self::Disabled {} => return Ok(None),
            Self::Custom { server, pubkey } => (server.as_str(), pubkey.as_str()),
            Self::Official {} => {
                let config = official();
                let endpoint = config["endpoints"][0].as_str().unwrap_or_default();
                let path = if community {
                    "/updates/windows/community/latest.json"
                } else {
                    "/updates/windows/latest.json"
                };
                let server = endpoint.strip_suffix(path).ok_or("发行配置不完整")?;
                if server.ends_with(".invalid") {
                    return Err("此发行版未设置官方更新源");
                }
                (server, config["pubkey"].as_str().unwrap_or_default())
            }
        };
        let raw = server.trim();
        let host = raw.strip_prefix("https://").ok_or(BAD_HOST)?;
        let host = host.strip_suffix('/').unwrap_or(host);
        if host.is_empty()
            || host.contains(['/', '@', '?', '#', '\\', '%'])
            || host.chars().any(|c| c.is_whitespace() || c.is_control())
            || host.ends_with(':')
        {
            return Err(BAD_HOST);
        }
        let url = Url::parse(raw).map_err(|_| BAD_HOST)?;
        if url.host().is_none() || url.port() == Some(0) || url.path() != "/" {
            return Err(BAD_HOST);
        }
        let key = pubkey.trim();
        if key.len() > 2048 {
            return Err(BAD_KEY);
        }
        let text = decode(key).ok_or(BAD_KEY)?;
        if !text.starts_with("untrusted comment: ")
            || text.lines().count() != 2
            || text.contains("secret key")
        {
            return Err(BAD_KEY);
        }
        PublicKey::decode(&text).map_err(|_| BAD_KEY)?;
        Ok(Some(Feed {
            origin: url.origin().ascii_serialization(),
            pubkey: key.into(),
            community,
            id: key_id(&text).ok_or(BAD_KEY)?,
        }))
    }
}
impl Feed {
    fn base(&self) -> String {
        format!(
            "{}/updates/windows/{}",
            self.origin,
            if self.community { "community/" } else { "" }
        )
    }
    pub fn manifest(&self) -> String {
        format!("{}latest.json", self.base())
    }
    pub fn installer(&self) -> String {
        format!("{}AnyPath-setup.exe", self.base())
    }
    pub fn package(&self, version: &str) -> String {
        format!("{}AnyPath_{}_x64-setup.exe", self.base(), version)
    }
    pub fn socket(&self) -> String {
        format!(
            "wss://{}/ws/releases{}",
            &self.origin[8..],
            if self.community {
                "?channel=community"
            } else {
                ""
            }
        )
    }
    pub fn authority(&self) -> String {
        let url = Url::parse(&self.origin).unwrap();
        format!(
            "{}:{}",
            url.host_str().unwrap(),
            url.port_or_known_default().unwrap()
        )
    }
    pub fn validate_manifest(&self, data: &serde_json::Value) -> Result<(), &'static str> {
        let platform = &data["platforms"]["windows-x86_64"];
        let version = data["version"].as_str().unwrap_or_default();
        if version.split('.').count() != 3
            || !version
                .split('.')
                .all(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit()))
            || platform["url"] != self.package(version)
        {
            return Err("清单版本或安装包地址与所选渠道不符");
        }
        let sig =
            decode(platform["signature"].as_str().unwrap_or_default()).ok_or("清单缺少更新签名")?;
        Signature::decode(&sig).map_err(|_| "清单签名格式无效")?;
        if key_id(&sig) != Some(self.id) {
            return Err("公钥与清单签名的密钥标识不一致");
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests;
impl Default for Source {
    fn default() -> Self {
        Self::Official {}
    }
}
