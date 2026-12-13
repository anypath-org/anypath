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
pub struct Device(Mutex<Option<(String, Child)>>);
pub fn running_for(app: &AppHandle, owner: &str) -> bool {
    let device = app.state::<Device>();
    let mut active = device.0.lock().unwrap();
    active
        .as_mut()
        .is_some_and(|(id, child)| id == owner && matches!(child.try_wait(), Ok(None)))
}
pub fn stop(app: &AppHandle, owner: &str) {
    let device = app.state::<Device>();
    let mut active = device.0.lock().unwrap();
    if active.as_ref().is_some_and(|(id, _)| id == owner) {
        if let Some((_, mut child)) = active.take() {
            drop(child.stdin.take());
            let _ = child.wait();
        }
    }
}
pub fn pair(app: &AppHandle, server: String, owner: String) -> Result<String, &'static str> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(|_| "无法创建配对请求")?;
    let proof: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let digest = crate::workspace::hash(&proof);
    launch(
        app,
        app.state::<Device>(),
        server,
        proof,
        String::new(),
        true,
        owner,
    )?;
    Ok(digest)
}
#[tauri::command]
pub fn device_running(device: State<Device>) -> bool {
    let mut active = device.0.lock().unwrap();
    if let Some((_, child)) = active.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return true;
        }
        *active = None;
    }
    false
}
#[tauri::command]
pub async fn manage_device(
    app: AppHandle,
    device: State<'_, Device>,
    server: String,
    key: String,
    auto: String,
    start: bool,
) -> Result<String, &'static str> {
    launch(&app, device, server, key, auto, start, String::new())
}
fn launch(
    app: &AppHandle,
    device: State<'_, Device>,
    server: String,
    key: String,
    auto: String,
    start: bool,
    owner: String,
) -> Result<String, &'static str> {
    let mut active = device.0.lock().unwrap();
    if !start {
        if let Some((_, mut child)) = active.take() {
            drop(child.stdin.take());
            let _ = child.wait();
        }
        return Ok("本机设备已停止".into());
    }
    if let Some((_, c)) = active.as_mut() {
        if matches!(c.try_wait(), Ok(None)) {
            return Err("已有下载设备运行，请先在我的设备中停止，或关闭自动配对后连接");
        }
    }
    let url = crate::workspace::origin(&server)?;
    if !(32..=1024).contains(&key.len()) || !key.bytes().all(|c| c.is_ascii_graphic()) {
        return Err("设备密钥格式无效");
    }
    if auto.len() > 512
        || auto.split('/').any(|s| matches!(s, ".." | "."))
        || auto.contains(['\\', '\n', '\r', ':'])
    {
        return Err("请填写网盘相对目录");
    }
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
        .env("REMOTE", "pikpak:")
        .env("AUTO_FOLDER", auto)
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
    *active = Some((owner, child));
    Ok(format!(
        "已启动，连接状态请在远程空间查看。下载位置 {}",
        dir.display()
    ))
}
