use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};
use url::Url;
pub mod version;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub enum Source {
    Official {},
    Beta {},
    Custom { server: String, pubkey: String },
    Disabled {},
}

/// One entry of the channel manifest. Every platform shares the same
/// directory; the file name is fixed by target and version.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Target {
    WindowsX64,
    WindowsArm64,
    MacX64,
    MacArm64,
    LinuxX64,
    LinuxArm64,
    AndroidArm64,
}
impl Target {
    pub const ALL: [Target; 7] = [
        Self::WindowsX64,
        Self::WindowsArm64,
        Self::MacX64,
        Self::MacArm64,
        Self::LinuxX64,
        Self::LinuxArm64,
        Self::AndroidArm64,
    ];
    pub fn key(self) -> &'static str {
        match self {
            Self::WindowsX64 => "windows-x86_64",
            Self::WindowsArm64 => "windows-aarch64",
            Self::MacX64 => "darwin-x86_64",
            Self::MacArm64 => "darwin-aarch64",
            Self::LinuxX64 => "linux-x86_64-appimage",
            Self::LinuxArm64 => "linux-aarch64-appimage",
            Self::AndroidArm64 => "android-aarch64",
        }
    }
    pub fn file(self, version: &str) -> String {
        let suffix = match self {
            Self::WindowsX64 => return format!("AnyPath_{version}_x64-setup.exe"),
            Self::WindowsArm64 => "Windows-arm64.exe",
            Self::MacX64 => "macOS-x64.app.tar.gz",
            Self::MacArm64 => "macOS-arm64.app.tar.gz",
            Self::LinuxX64 => "Linux-x64.AppImage",
            Self::LinuxArm64 => "Linux-arm64.AppImage",
            Self::AndroidArm64 => "Android-arm64.apk",
        };
        format!("AnyPath-{version}-{suffix}")
    }
    /// The entry for the running build. Linux always uses the AppImage entry;
    /// DEB installs only read its version.
    pub fn current() -> Option<Self> {
        Some(match (std::env::consts::OS, std::env::consts::ARCH) {
            ("windows", "x86_64") => Self::WindowsX64,
            ("windows", "aarch64") => Self::WindowsArm64,
            ("macos", "x86_64") => Self::MacX64,
            ("macos", "aarch64") => Self::MacArm64,
            ("linux", "x86_64") => Self::LinuxX64,
            ("linux", "aarch64") => Self::LinuxArm64,
            ("android", "aarch64") => Self::AndroidArm64,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug)]
pub struct Feed {
    pub origin: String,
    pub pubkey: String,
    id: [u8; 8],
    beta: bool,
    // The official source publishes each platform on its own: a manifest
    // and a release signal per target. Custom sources keep the combined
    // manifest, so self-hosted update servers need no change.
    split: bool,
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
    pub fn resolve(&self) -> Result<Option<Feed>, &'static str> {
        let (server, pubkey) = match self {
            Self::Disabled {} => return Ok(None),
            Self::Custom { server, pubkey } => (server.as_str(), pubkey.as_str()),
            Self::Beta {} => return Ok(Self::Official {}.resolve()?.map(Feed::beta)),
            Self::Official {} => {
                let config = official();
                let endpoint = config["endpoints"][0].as_str().unwrap_or_default();
                let path = "/updates/windows/latest.json";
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
            id: key_id(&text).ok_or(BAD_KEY)?,
            beta: false,
            split: matches!(self, Self::Official {}),
        }))
    }
}
impl Feed {
    /// The beta channel shares the origin and key, with its own directory and signal.
    pub fn beta(self) -> Self {
        Self { beta: true, ..self }
    }
    fn base(&self) -> String {
        let dir = if self.beta { "windows-beta" } else { "windows" };
        format!("{}/updates/{dir}/", self.origin)
    }
    /// The manifest this client reads for `target`.
    pub fn manifest(&self, target: Target) -> String {
        if self.split {
            format!("{}{}.json", self.base(), target.key())
        } else {
            self.combined()
        }
    }
    /// The manifest shared by every platform: custom sources, and clients
    /// up to 1.0.10-beta.4 on the official one.
    pub fn combined(&self) -> String {
        format!("{}latest.json", self.base())
    }
    pub fn installer(&self) -> String {
        format!("{}AnyPath-setup.exe", self.base())
    }
    pub fn package(&self, version: &str, target: Target) -> String {
        format!("{}{}", self.base(), target.file(version))
    }
    pub fn socket(&self, target: Target) -> String {
        let path = if self.beta {
            "/ws/releases/beta"
        } else {
            "/ws/releases"
        };
        let own = if self.split {
            format!("/{}", target.key())
        } else {
            String::new()
        };
        format!("wss://{}{path}{own}", &self.origin[8..])
    }
    pub fn authority(&self) -> String {
        let url = Url::parse(&self.origin).unwrap();
        format!(
            "{}:{}",
            url.host_str().unwrap(),
            url.port_or_known_default().unwrap()
        )
    }
    pub fn validate_manifest(
        &self,
        data: &serde_json::Value,
        target: Target,
    ) -> Result<(), &'static str> {
        let platform = &data["platforms"][target.key()];
        let version = data["version"].as_str().unwrap_or_default();
        if version::parse(version).is_none()
            || (version::is_beta(version) && !self.beta)
            || platform["url"] != self.package(version, target)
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
    /// Verifies a downloaded package as the desktop updater does: the
    /// signature must match this feed's key and be bound to `version`.
    pub fn verify_package(
        &self,
        data: &[u8],
        signature: &str,
        version: &str,
    ) -> Result<(), &'static str> {
        const BAD: &str = "安装包签名无效";
        let key = PublicKey::decode(&decode(&self.pubkey).ok_or(BAD)?).map_err(|_| BAD)?;
        let sig = Signature::decode(&decode(signature.trim()).ok_or(BAD)?).map_err(|_| BAD)?;
        key.verify(data, &sig, true).map_err(|_| BAD)?;
        // The trusted comment is covered by the global signature checked above.
        let signed = sig
            .trusted_comment()
            .split('\t')
            .find_map(|field| field.strip_prefix("version:"));
        if signed != Some(version) {
            return Err("安装包签名与版本不符");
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
