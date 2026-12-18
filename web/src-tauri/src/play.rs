// Playing audio and video of device services (openspec remote-playback).
// The shell signs play addresses: one file of one device service, read-only,
// for at most 12 hours, checked by the local proxy (internal/mesh/proxy.go)
// with its token. Neither plugins nor outside players get the token. Players
// come from a fixed table; the page only names one of them.
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

const LIFETIME: u64 = 12 * 3600;

/// HMAC-SHA256 as in internal/mesh PlaySignature.
fn signature(token: &str, path: &str, expiry: u64) -> String {
    let mut key = [0u8; 64];
    if token.len() > 64 {
        key[..32].copy_from_slice(&Sha256::digest(token.as_bytes()));
    } else {
        key[..token.len()].copy_from_slice(token.as_bytes());
    }
    let pad = |b: u8| key.iter().map(|k| k ^ b).collect::<Vec<u8>>();
    let inner = Sha256::new()
        .chain_update(pad(0x36))
        .chain_update(format!("GET\n{path}\n{expiry}"))
        .finalize();
    let outer = Sha256::new().chain_update(pad(0x5c)).chain_update(inner).finalize();
    outer.iter().map(|b| format!("{b:02x}")).collect()
}

fn encode(segment: &str) -> String {
    let mut out = String::new();
    for b in segment.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// The play address of a file: proxy origin, device, service and path as
/// the plugin gave them (no query), valid until `now + LIFETIME`.
fn address(proxy: &str, token: &str, device: &str, service: &str, path: &str, now: u64) -> Result<String, String> {
    let valid = |s: &str| !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if device.len() != 32 || !device.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()) || !valid(service) || service == "info" {
        return Err("参数无效".into());
    }
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    if path.contains(['?', '#']) || parts.iter().any(|p| p.is_empty() || *p == "." || *p == "..") {
        return Err("路径无效".into());
    }
    let plain = format!("/d/{device}/{service}/{}", parts.join("/"));
    let encoded = format!("/d/{device}/{service}/{}", parts.iter().map(|p| encode(p)).collect::<Vec<_>>().join("/"));
    let expiry = now + LIFETIME;
    Ok(format!("{proxy}{encoded}?p={expiry}.{}", signature(token, &plain, expiry)))
}

async fn issue(app: &AppHandle, device: &str, service: &str, path: &str) -> Result<String, String> {
    let status = {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || app.state::<crate::node::Node>().status())
            .await
            .map_err(|_| "本机设备未响应")?
    };
    let st = status.get("status").ok_or("本机设备未运行")?;
    let proxy = st.get("proxy").and_then(Value::as_str).ok_or("本机设备未运行")?;
    let token = st.get("token").and_then(Value::as_str).ok_or("本机设备未运行")?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "系统时间无效")?
        .as_secs();
    address(proxy, token, device, service, path, now)
}

/// A play address for the player in AnyPath's own page or for copying.
#[tauri::command]
pub async fn play_address(app: AppHandle, device: String, service: String, path: String) -> Result<String, String> {
    issue(&app, &device, &service, &path).await
}

#[derive(Clone, Copy)]
#[cfg_attr(not(desktop), allow(dead_code))]
struct Player {
    id: &'static str,
    name: &'static str,
}

#[cfg(target_os = "macos")]
const PLAYERS: &[(Player, &[&str])] = &[
    (Player { id: "iina", name: "IINA" }, &["IINA.app"]),
    (Player { id: "vlc", name: "VLC" }, &["VLC.app"]),
    (Player { id: "mpv", name: "mpv" }, &["mpv.app"]),
];
#[cfg(windows)]
const PLAYERS: &[(Player, &[&str])] = &[
    (Player { id: "potplayer", name: "PotPlayer" }, &[r"DAUM\PotPlayer\PotPlayerMini64.exe", r"PotPlayer\PotPlayerMini64.exe", r"DAUM\PotPlayer\PotPlayerMini.exe"]),
    (Player { id: "vlc", name: "VLC" }, &[r"VideoLAN\VLC\vlc.exe"]),
    (Player { id: "mpv", name: "mpv" }, &[r"mpv\mpv.exe"]),
    (Player { id: "mpc-hc", name: "MPC-HC" }, &[r"MPC-HC\mpc-hc64.exe", r"MPC-HC\mpc-hc.exe"]),
    (Player { id: "mpc-be", name: "MPC-BE" }, &[r"MPC-BE x64\mpc-be64.exe", r"MPC-BE\mpc-be.exe"]),
];
#[cfg(all(desktop, not(any(target_os = "macos", windows))))]
const PLAYERS: &[(Player, &[&str])] = &[
    (Player { id: "mpv", name: "mpv" }, &["mpv"]),
    (Player { id: "vlc", name: "VLC" }, &["vlc"]),
];

/// Where an installed player is, if anywhere.
#[cfg(desktop)]
fn locate(places: &[&str]) -> Option<std::path::PathBuf> {
    #[cfg(target_os = "macos")]
    let roots: Vec<std::path::PathBuf> = [Some("/Applications".into()), dirs::home_dir().map(|h| h.join("Applications"))]
        .into_iter()
        .flatten()
        .collect();
    #[cfg(windows)]
    let roots: Vec<std::path::PathBuf> = ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "LOCALAPPDATA"]
        .iter()
        .filter_map(|v| std::env::var_os(v).map(std::path::PathBuf::from))
        .chain(std::env::var_os("LOCALAPPDATA").map(|l| std::path::PathBuf::from(l).join("Programs")))
        .collect();
    #[cfg(not(any(target_os = "macos", windows)))]
    let roots: Vec<std::path::PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    let found = roots.iter().flat_map(|r| places.iter().map(move |p| r.join(p))).find(|p| p.exists());
    // mpv on Windows is often unpacked anywhere and put on PATH.
    #[cfg(windows)]
    let found = found.or_else(|| {
        let exe = std::path::Path::new(places[0]).file_name()?;
        std::env::var_os("PATH").and_then(|p| std::env::split_paths(&p).map(|d| d.join(exe)).find(|p| p.is_file()))
    });
    found
}

/// Players installed on this computer, from the fixed table.
#[tauri::command]
pub async fn players() -> Vec<Value> {
    #[cfg(desktop)]
    return tauri::async_runtime::spawn_blocking(|| {
        PLAYERS
            .iter()
            .filter(|(_, places)| locate(places).is_some())
            .map(|(p, _)| serde_json::json!({ "id": p.id, "name": p.name }))
            .collect()
    })
    .await
    .unwrap_or_default();
    #[cfg(not(desktop))]
    Vec::new()
}

/// Opens a file of a device service in an installed player. The address
/// is one argument of the program; no shell reads it.
#[tauri::command]
pub async fn play_with(app: AppHandle, player: String, device: String, service: String, path: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let (_, places) = PLAYERS.iter().find(|(p, _)| p.id == player).ok_or("不支持的播放器")?;
        let program = locate(places).ok_or("没有找到该播放器")?;
        let url = issue(&app, &device, &service, &path).await?;
        #[cfg(target_os = "macos")]
        let mut command = {
            let mut c = std::process::Command::new("/usr/bin/open");
            c.arg("-a").arg(&program).arg(&url);
            c
        };
        #[cfg(not(target_os = "macos"))]
        let mut command = {
            let mut c = std::process::Command::new(&program);
            c.arg(&url);
            c
        };
        command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|_| "无法启动播放器")?;
        Ok(())
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, player, device, service, path);
        Err("此平台不支持".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The same vector as PlaySignature in internal/mesh.
    #[test]
    fn signature_matches_the_proxy() {
        assert_eq!(
            signature("secret", "/d/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/files/v1/视频/a b.mp4", 1700000000),
            "ee737037837de9bd6a01c7e01c89e95dc5df5d3f45e889a3630fbc2cae8efd22"
        );
    }

    #[test]
    fn addresses() {
        let dev = "a".repeat(32);
        let url = address("http://127.0.0.1:9", "secret", &dev, "files", "v1/视频/a b.mp4", 1700000000 - LIFETIME).unwrap();
        assert_eq!(
            url,
            format!("http://127.0.0.1:9/d/{dev}/files/v1/%E8%A7%86%E9%A2%91/a%20b.mp4?p=1700000000.ee737037837de9bd6a01c7e01c89e95dc5df5d3f45e889a3630fbc2cae8efd22")
        );
        for (d, s, p) in [
            ("A".repeat(32), "files", "v1/a"),
            (dev.clone(), "info", "a"),
            (dev.clone(), "Files", "a"),
            (dev.clone(), "files", "v1/../a"),
            (dev.clone(), "files", "v1/a?upload"),
            (dev.clone(), "files", "v1//a"),
        ] {
            assert!(address("http://x", "t", &d, s, p, 0).is_err(), "{d} {s} {p}");
        }
    }
}
