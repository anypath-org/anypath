//! What plugins keep secret (openspec/changes/sync-key, docs/decisions/0014):
//! texts encrypted on this device, the sync key of an account, texts sealed
//! with it for the space server, and backups under a password. Plugins never
//! get a key; the caller names the plugin, which every key and ciphertext is
//! bound to.
mod backup;
#[cfg(windows)]
pub mod credentials;
mod seal;
mod store;
mod synckey;
#[cfg(any(windows, target_os = "macos"))]
mod system;

pub use backup::{backup, restore};
pub use store::{DeviceKey, FileKey, Opened, Vault};
pub use synckey::{Fresh, fresh, matches};
#[cfg(any(windows, target_os = "macos"))]
pub use system::SystemKey;

pub type Result<T> = std::result::Result<T, String>;
