use crate::proxy::Network;
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct Device(Mutex<Option<(String, String, Child)>>);

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    account: String,
    auto: String,
    folder: String,
}

fn encode(profile: Option<Profile>) -> Result<String, &'static str> {
    if let Some(p) = &profile {
        let mut bytes = p.account.bytes();
        if !(2..=64).contains(&p.account.len())
            || !bytes.next().is_some_and(|c| c.is_ascii_alphanumeric())
            || !bytes.all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        {
            return Err("请填写有效的 rclone 账号名称");
        }
        for dir in [&p.auto, &p.folder] {
            if !dir.is_empty()
                && (dir.len() > 512
                    || dir.contains(['\\', ':', '*', '?', '<', '>', '|', '"'])
                    || dir.chars().any(char::is_control)
                    || dir.split('/').any(|s| {
                        s.is_empty()
                            || s.ends_with(['.', ' '])
                            || std::path::Path::new(s).is_absolute()
                    }))
            {
                return Err("请填写有效的相对目录");
            }
        }
    }
    serde_json::to_string(&profile).map_err(|_| "设备配置无效")
}

#[tauri::command]
pub fn configure_device(
    device: State<Device>,
    owner: String,
    server: String,
    profile: Option<Profile>,
) -> Result<bool, &'static str> {
    let encoded = encode(profile)?;
    let mut active = device.0.lock().unwrap();
    let Some((id, origin, child)) = active.as_mut() else {
        return Ok(false);
    };
    if id != &owner || origin != &server || !matches!(child.try_wait(), Ok(None)) {
        return Ok(false);
    }
    writeln!(child.stdin.as_mut().ok_or("设备已停止")?, "{encoded}")
        .map_err(|_| "更新设备配置失败，请重启设备")?;
    Ok(true)
}

pub fn running_for(app: &AppHandle, owner: &str) -> bool {
    let device = app.state::<Device>();
    let mut active = device.0.lock().unwrap();
    active
        .as_mut()
        .is_some_and(|(id, _, child)| id == owner && matches!(child.try_wait(), Ok(None)))
}
pub fn stop(app: &AppHandle, owner: &str) {
    let device = app.state::<Device>();
    let mut active = device.0.lock().unwrap();
    if active.as_ref().is_some_and(|(id, _, _)| id == owner) {
        if let Some((_, _, mut child)) = active.take() {
            drop(child.stdin.take());
            let _ = child.wait();
        }
    }
}
pub fn pair(
    app: &AppHandle,
    server: String,
    owner: String,
    label: String,
    profile: Option<Profile>,
) -> Result<String, &'static str> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(|_| "无法创建配对请求")?;
    let proof: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let digest = crate::workspace::hash(&proof);
    launch(
        app,
        app.state::<Device>(),
        server,
        proof,
        label,
        profile,
        true,
        owner,
    )?;
    Ok(digest)
}
#[tauri::command]
pub fn device_running(device: State<Device>) -> Option<String> {
    let mut active = device.0.lock().unwrap();
    if let Some((_, server, child)) = active.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Some(server.clone());
        }
        *active = None;
    }
    None
}
#[tauri::command]
pub async fn manage_device(
    app: AppHandle,
    device: State<'_, Device>,
    server: String,
    key: String,
    label: String,
    profile: Option<Profile>,
    start: bool,
) -> Result<String, &'static str> {
    launch(
        &app,
        device,
        server,
        key,
        label,
        profile,
        start,
        String::new(),
    )
}
fn launch(
    app: &AppHandle,
    device: State<'_, Device>,
    server: String,
    key: String,
    label: String,
    profile: Option<Profile>,
    start: bool,
    owner: String,
) -> Result<String, &'static str> {
    let mut active = device.0.lock().unwrap();
    if !start {
        if let Some((_, _, mut child)) = active.take() {
            drop(child.stdin.take());
            let _ = child.wait();
        }
        return Ok("本机设备已停止".into());
    }
    if let Some((_, _, c)) = active.as_mut() {
        if matches!(c.try_wait(), Ok(None)) {
            return Err("已有设备运行，请先在我的设备中停止，或关闭自动配对后连接");
        }
    }
    let url = crate::workspace::origin(&server)?;
    if !(32..=1024).contains(&key.len()) || !key.bytes().all(|c| c.is_ascii_graphic()) {
        return Err("设备密钥格式无效");
    }
    if label.chars().count() > 48 || label.chars().any(char::is_control) {
        return Err("设备名称无效");
    }
    let encoded = encode(profile)?;
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "无法读取应用目录")?
        .join("downloads")
        .join(
            Sha256::digest(url.origin().ascii_serialization().as_bytes())
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>(),
        );
    let binary = std::env::current_exe()
        .map_err(|_| "无法定位程序")?
        .with_file_name("anypath-agent.exe");
    let mut cmd = Command::new(binary);
    cmd.env("ANYPATH_SIDECAR", "1")
        .env("ANYPATH_PAIR", if owner.is_empty() { "0" } else { "1" })
        .env("SERVER_URL", url.as_str())
        .env("DOWNLOAD_DIR", &dir)
        .env("DEVICE_NAME", label)
        .env("ANYPATH_CLOUD_PROFILE", encoded)
        .env_remove("REMOTE")
        .env_remove("AUTO_FOLDER")
        .env_remove("AGENT_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x08000000);
    let net = app.state::<Network>();
    if net.proxy.enabled {
        cmd.env("ANYPATH_SERVER_PROXY", &net.proxy.address);
    } else {
        cmd.env_remove("ANYPATH_SERVER_PROXY");
    }
    let mut child = cmd.spawn().map_err(|_| "未能启动内置设备，请检查安装包")?;
    if writeln!(child.stdin.as_mut().unwrap(), "{key}").is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("设备启动中断");
    }
    *active = Some((owner, url.origin().ascii_serialization(), child));
    Ok("已启动，请在对应空间查看连接状态".into())
}
