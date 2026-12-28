// Device of the signed-in account and native plugins (docs/decisions/0009,
// 0011). Desktops start `anypath-agent host` with the client: it runs the
// native plugins of the open space and, after sign-in, the device that keeps
// the tunnel, joins the private network, publishes plugin services and
// offers a token-protected local proxy. Android loads the Go library
// libanypathnode.so, runs only the device and only while the app is in
// front; it has no native plugins.
use serde_json::{Value, json};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

#[derive(serde::Deserialize, serde::Serialize)]
pub struct Credential {
    id: String,
    credential: String,
}

fn origin_of(server: &str) -> Result<String, String> {
    let url = anypath_space::origin(server).map_err(|e| e.to_string())?;
    Ok(url.origin().ascii_serialization())
}

fn node_dir(app: &AppHandle, origin: &str) -> Result<PathBuf, &'static str> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "无法读取应用目录")?
        .join("node")
        .join(crate::workspace::hash(origin)))
}

fn start_line(dir: &PathBuf, origin: &str, proxy: String, credential: Option<Credential>, publish: bool) -> Value {
    json!({ "server": origin, "dir": dir, "proxy": proxy, "credential": credential, "publish": publish })
}

/// Starts the device for an account server. A credential replaces the stored
/// one; without it the stored credential is used, and null is returned when
/// this client has none. Returns the first report.
/// publish: the space declares a device network, so plugin services are
/// published.
#[tauri::command]
pub async fn node_start(
    app: AppHandle,
    server: String,
    credential: Option<Credential>,
    publish: Option<bool>,
) -> Result<Value, String> {
    let origin = origin_of(&server)?;
    let dir = node_dir(&app, &origin)?;
    blocking(move || app.state::<Node>().start(&app, origin, dir, credential, publish.unwrap_or(false))).await
}

/// Latest report of the running device, or null.
#[tauri::command]
pub async fn node_status(app: AppHandle) -> Result<Value, String> {
    blocking(move || Ok(app.state::<Node>().status())).await
}

/// Stops the device. With forget, its credential and network state are
/// removed (logout, account switch, revocation); plugins and their data stay.
#[tauri::command]
pub async fn node_stop(app: AppHandle, server: String, forget: bool) -> Result<(), String> {
    let origin = origin_of(&server)?;
    let dir = node_dir(&app, &origin)?;
    blocking(move || {
        app.state::<Node>().stop();
        if forget {
            forget_device(&dir);
        }
        Ok(())
    })
    .await
}

pub(crate) async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "本机设备未响应".to_string())?
}

/// Makes a space current for native plugins: the plugins installed there
/// (verified packages, whether each is enabled and how it reaches the
/// internet) start and those of any
/// other space stop. Without a server no plugins run. Returns their states.
#[tauri::command]
pub async fn plugins_space(app: AppHandle, server: Option<String>, plugins: Vec<Value>) -> Result<Value, String> {
    #[cfg(desktop)]
    {
        let (space, legacy) = match server {
            Some(s) => {
                let origin = origin_of(&s)?;
                let legacy = node_dir(&app, &origin)?.join("shares.json");
                (origin, Some(legacy))
            }
            None => (String::new(), None),
        };
        let plugins = if space.is_empty() { vec![] } else { plugins };
        let plugins = with_proxy(plugins, &app.state::<crate::proxy::Network>().proxy.address);
        blocking(move || {
            app.state::<Node>()
                .call(&app, json!({ "op": "space", "space": space, "legacy": legacy, "plugins": plugins }))
        })
        .await
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, server, plugins);
        Ok(json!([]))
    }
}

/// The page only says that a plugin uses the proxy; its address is filled in
/// here. Without one the choice stays as it is and the device program refuses
/// to run the plugin.
#[cfg(desktop)]
fn with_proxy(mut plugins: Vec<Value>, address: &str) -> Vec<Value> {
    if !address.is_empty() {
        for p in plugins.iter_mut().filter(|p| p["network"] == "proxy") {
            p["network"] = json!(address);
        }
    }
    plugins
}

/// States of the native plugins of the current space.
#[tauri::command]
pub async fn plugins_state(app: AppHandle) -> Result<Value, String> {
    #[cfg(desktop)]
    return blocking(move || app.state::<Node>().call(&app, json!({ "op": "plugins" }))).await;
    #[cfg(target_os = "android")]
    {
        let _ = app;
        Ok(json!([]))
    }
}

/// Sends a request from a native plugin's settings view to the plugin's
/// /local/ interface on this machine.
#[tauri::command]
pub async fn plugin_local(
    app: AppHandle,
    id: String,
    method: String,
    path: String,
    kind: Option<String>,
    body: Option<String>,
) -> Result<Value, String> {
    #[cfg(desktop)]
    return blocking(move || {
        app.state::<Node>().call(
            &app,
            json!({
                "op": "local", "id": id, "method": method, "path": path, "type": kind, "body": body,
                "language": if crate::background::english() { "en" } else { "zh" },
            }),
        )
    })
    .await;
    #[cfg(target_os = "android")]
    {
        let _ = (app, id, method, path, kind, body);
        Err("Android 不支持原生插件".into())
    }
}

/// Removes the programs of an uninstalled native plugin. Its data stays.
#[tauri::command]
pub async fn plugin_uninstall(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(desktop)]
    return blocking(move || app.state::<Node>().call(&app, json!({ "op": "uninstall", "id": id })).map(|_| ())).await;
    #[cfg(target_os = "android")]
    {
        let _ = (app, id);
        Ok(())
    }
}

/// A system dialog that belongs to the main window. Windows opens one without
/// an owner behind the other windows; macOS finds the window by itself.
#[cfg(desktop)]
pub(crate) fn file_dialog(app: &AppHandle) -> rfd::AsyncFileDialog {
    let dialog = rfd::AsyncFileDialog::new();
    #[cfg(windows)]
    if let Some(main) = app.get_webview_window("main") {
        return dialog.set_parent(&main);
    }
    let _ = app;
    dialog
}

/// Lets the user choose a folder for a native plugin's settings view.
/// Returns the absolute path, or null when cancelled.
#[tauri::command]
pub async fn pick_directory(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let dir = file_dialog(&app).set_title(crate::background::text("选择文件夹", "Choose folder")).pick_folder().await;
        Ok(dir.map(|d| d.path().to_string_lossy().into_owned()))
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        Err("Android 不支持原生插件".into())
    }
}

/// Saves a file of a device service to a place the user chooses (desktop)
/// or the system downloads folder (Android). The content goes from the local proxy
/// straight to disk; progress arrives as "save" events {id, received,
/// total}. Returns the file name saved, or null when cancelled.
#[tauri::command]
pub async fn service_save(
    app: AppHandle,
    id: u32,
    device: String,
    service: String,
    path: String,
    name: String,
) -> Result<Option<String>, String> {
    use tauri::Emitter;
    let valid = |s: &str| !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if device.len() != 32 || !device.bytes().all(|b| b.is_ascii_hexdigit()) || !valid(&service) || service == "info" {
        return Err("参数无效".into());
    }
    let name: String = name
        .chars()
        .filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c))
        .take(200)
        .collect();
    let name = if name.trim().is_empty() { "download".to_string() } else { name };
    let status = {
        let app = app.clone();
        blocking(move || Ok(app.state::<Node>().status())).await?
    };
    let st = status.get("status").ok_or("本机设备未运行")?;
    let proxy = st.get("proxy").and_then(Value::as_str).ok_or("本机设备未运行")?;
    let token = st.get("token").and_then(Value::as_str).ok_or("本机设备未运行")?;
    let (path, query) = path.split_once('?').unwrap_or((&path, ""));
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    if parts.iter().any(|p| *p == "." || *p == "..") || query.contains(['#', ' ']) {
        return Err("路径无效".into());
    }
    let path = parts.into_iter().map(encode).collect::<Vec<_>>().join("/");
    let query = if query.is_empty() { String::new() } else { format!("?{query}") };
    let url = format!("{proxy}/d/{device}/{service}/{path}{query}");
    #[cfg(desktop)]
    let target = match file_dialog(&app).set_title(crate::background::text("保存文件", "Save file")).set_file_name(&name).save_file().await {
        Some(f) => f.path().to_path_buf(),
        None => return Ok(None),
    };
    let client = reqwest::Client::new();
    let mut resp = client
        .get(&url)
        .header("X-AnyPath-Token", token)
        .send()
        .await
        .map_err(|_| "设备无法访问")?;
    if !resp.status().is_success() {
        return Err(format!("下载失败（{}）", resp.status().as_u16()));
    }
    let total = resp.content_length();
    #[cfg(desktop)]
    let part = target.with_extension("anypath-download");
    // Android: into the app cache first; the system downloads folder is
    // only reachable through the media store, which native code fills.
    #[cfg(target_os = "android")]
    let part = staging(&app, id)?;
    let mut file = std::fs::File::create(&part).map_err(|_| "无法写入所选位置")?;
    let mut received: u64 = 0;
    let mut last = std::time::Instant::now();
    loop {
        let chunk = match resp.chunk().await {
            Ok(Some(c)) => c,
            Ok(None) => break,
            Err(_) => {
                let _ = std::fs::remove_file(&part);
                return Err("下载中断".into());
            }
        };
        use std::io::Write;
        if file.write_all(&chunk).is_err() {
            let _ = std::fs::remove_file(&part);
            return Err("无法写入所选位置".into());
        }
        received += chunk.len() as u64;
        if last.elapsed().as_millis() > 200 {
            last = std::time::Instant::now();
            let _ = app.emit("save", json!({ "id": id, "received": received, "total": total }));
        }
    }
    drop(file);
    #[cfg(desktop)]
    let saved = {
        std::fs::rename(&part, &target).map_err(|_| "无法写入所选位置")?;
        target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(name)
    };
    #[cfg(target_os = "android")]
    let saved = {
        let app = app.clone();
        blocking(move || {
            let result = app
                .state::<tauri_plugin_anypath_installer::Installer<tauri::Wry>>()
                .export(&part, &name);
            let _ = std::fs::remove_file(&part);
            result
        })
        .await?
    };
    let _ = app.emit("save", json!({ "id": id, "received": received, "total": total, "done": true }));
    Ok(Some(saved))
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

#[cfg(target_os = "android")]
pub(crate) fn staging(app: &AppHandle, id: u32) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|_| "无法写入缓存")?.join("downloads");
    std::fs::create_dir_all(&dir).map_err(|_| "无法写入缓存")?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    Ok(dir.join(format!("{nanos}-{id}.part")))
}

fn forget_device(dir: &std::path::Path) {
    for name in ["device.json", "mesh.json", "tailnet"] {
        let p = dir.join(name);
        let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
    }
}

fn platform() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macos",
        "android" => "android",
        "windows" => "windows",
        _ => "linux",
    }
}

fn device_name() -> String {
    #[cfg(target_os = "android")]
    let name = std::process::Command::new("getprop")
        .arg("ro.product.model")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .unwrap_or_default();
    #[cfg(desktop)]
    let name = gethostname::gethostname().to_string_lossy().into_owned();
    let name = name.trim();
    let name = name.strip_suffix(".local").unwrap_or(name);
    let name: String = name.chars().filter(|c| !c.is_control()).take(48).collect();
    let name = name.trim();
    if name.is_empty() || name == "localhost" {
        match platform() {
            "android" => "Android".into(),
            "macos" => "Mac".into(),
            "windows" => "Windows".into(),
            _ => "Linux".into(),
        }
    } else {
        name.into()
    }
}

/// Joins the signed-in account of an open workspace as a device and starts
/// it. The credential goes from the account server straight to the device
/// directory; the webview never sees it. A stored device that the account
/// still lists is reused.
#[tauri::command]
pub async fn node_join(
    app: AppHandle,
    spaces: State<'_, crate::workspace::Workspaces>,
    id: String,
    publish: Option<bool>,
) -> Result<Value, String> {
    let space = spaces.get(&id)?;
    let origin = origin_of(space.server())?;
    let dir = node_dir(&app, &origin)?;
    let stored = std::fs::read(dir.join("device.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.get("id").and_then(Value::as_str).map(String::from));
    let mut credential = None;
    if let Some(stored) = stored {
        let (r, _) = space.request("devices", String::new()).await?;
        if r.status == 401 {
            return Err("请登录".into());
        }
        let listed = r.status == 200
            && serde_json::from_str::<Vec<Value>>(&r.body)
                .is_ok_and(|l| l.iter().any(|d| d.get("id").and_then(Value::as_str) == Some(&stored)));
        if !listed {
            app.state::<Node>().stop();
            forget_device(&dir);
            credential = Some(register(&space).await?);
        }
    } else {
        credential = Some(register(&space).await?);
    }
    blocking(move || app.state::<Node>().start(&app, origin, dir, credential, publish.unwrap_or(false))).await
}

async fn register(space: &anypath_space::Space) -> Result<Credential, String> {
    let body = json!({ "name": device_name(), "platform": platform() });
    let r = space.register_device(body.to_string()).await?;
    if r.status != 201 {
        return Err(if r.body.is_empty() { "无法添加本机设备".into() } else { r.body });
    }
    serde_json::from_str(&r.body).map_err(|_| "设备凭据无效".into())
}

#[cfg(desktop)]
pub fn shutdown(app: &AppHandle) {
    if let Some(node) = app.try_state::<Node>() {
        node.shutdown();
    }
}

#[cfg(desktop)]
pub use desktop::Node;
#[cfg(target_os = "android")]
pub use android::Node;

#[cfg(desktop)]
mod desktop {
    use super::*;
    use std::{
        collections::HashMap,
        io::{BufRead, BufReader, Write},
        process::{Child, ChildStdin, Command, Stdio},
        sync::{Arc, Mutex, mpsc},
        time::Duration,
    };
    use tauri::Emitter;

    type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>>;

    /// The `anypath-agent host` child process.
    #[derive(Default)]
    pub struct Node(Mutex<Option<Host>>);

    struct Host {
        child: Child,
        stdin: ChildStdin,
        seq: u64,
        pending: Pending,
    }

    fn spawn(app: &AppHandle) -> Result<Host, String> {
        let root = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "无法读取应用目录")?
            .join("plugins");
        std::fs::create_dir_all(&root).map_err(|_| "无法创建插件目录")?;
        let binary = std::env::current_exe()
            .map_err(|_| "无法定位程序")?
            .with_file_name(format!("anypath-agent{}", std::env::consts::EXE_SUFFIX));
        let mut cmd = Command::new(binary);
        cmd.arg("host")
            .arg("-root")
            .arg(&root)
            .env_remove("AGENT_KEY")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        // Plugin programs are downloaded through the client proxy too, and
        // plugins that follow the client use it.
        {
            let net = app.state::<crate::proxy::Network>();
            if net.proxy.enabled {
                cmd.arg("-proxy").arg(&net.proxy.address);
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd.spawn().map_err(|_| "未能启动本机设备程序，请检查安装包")?;
        let stdin = child.stdin.take().ok_or("设备程序启动中断")?;
        let stdout = child.stdout.take().ok_or("设备程序启动中断")?;
        let pending: Pending = Arc::default();
        let waiting = pending.clone();
        let handle = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
                if let Some(seq) = v.get("seq").and_then(Value::as_u64) {
                    if let Some(tx) = waiting.lock().unwrap().remove(&seq) {
                        let _ = tx.send(match v.get("error").and_then(Value::as_str) {
                            Some(e) => Err(e.to_string()),
                            None => Ok(v.get("value").cloned().unwrap_or(Value::Null)),
                        });
                    }
                    continue;
                }
                match v.get("event").and_then(Value::as_str) {
                    Some("node") => {
                        let _ = handle.emit("node", v.get("report").cloned().unwrap_or(Value::Null));
                    }
                    Some("plugins") => {
                        let _ = handle.emit("plugins", v.get("plugins").cloned().unwrap_or(Value::Null));
                    }
                    // A native plugin's program asks for a notification; the
                    // device program has checked its permission.
                    Some("notice") => {
                        if let Some(item) = v.get("notice").and_then(|n| serde_json::from_value(n.clone()).ok()) {
                            crate::plugin_notify::show_now(&handle, item);
                        }
                    }
                    _ => {}
                }
            }
            for (_, tx) in waiting.lock().unwrap().drain() {
                let _ = tx.send(Err("本机设备程序已停止".into()));
            }
            let _ = handle.emit("node", json!({ "stopped": true }));
        });
        Ok(Host { child, stdin, seq: 0, pending })
    }

    impl Node {
        /// Sends one request to the host process, starting it when needed,
        /// and waits for its reply.
        pub fn call(&self, app: &AppHandle, mut request: Value) -> Result<Value, String> {
            let rx = {
                let mut host = self.0.lock().unwrap();
                if !host.as_mut().is_some_and(|h| matches!(h.child.try_wait(), Ok(None))) {
                    *host = Some(spawn(app)?);
                }
                let h = host.as_mut().unwrap();
                h.seq += 1;
                request["seq"] = json!(h.seq);
                let (tx, rx) = mpsc::channel();
                h.pending.lock().unwrap().insert(h.seq, tx);
                if writeln!(h.stdin, "{request}").is_err() {
                    h.pending.lock().unwrap().remove(&h.seq);
                    return Err("本机设备程序已停止".into());
                }
                rx
            };
            rx.recv_timeout(Duration::from_secs(180))
                .map_err(|_| "本机设备程序未响应".to_string())?
        }

        pub fn start(
            &self,
            app: &AppHandle,
            origin: String,
            dir: PathBuf,
            credential: Option<Credential>,
            publish: bool,
        ) -> Result<Value, String> {
            if credential.is_none() && !dir.join("device.json").exists() {
                return Ok(Value::Null);
            }
            std::fs::create_dir_all(&dir).map_err(|_| "无法创建设备目录")?;
            let proxy = {
                let net = app.state::<crate::proxy::Network>();
                if net.proxy.enabled { net.proxy.address.clone() } else { String::new() }
            };
            let mut line = start_line(&dir, &origin, proxy, credential, publish);
            line["op"] = json!("start");
            self.call(app, line)
        }

        /// Latest report of the device, or null. Does not start the host.
        pub fn status(&self) -> Value {
            if self.0.lock().unwrap().is_none() {
                return Value::Null;
            }
            self.request_existing(json!({ "op": "status" })).unwrap_or(Value::Null)
        }

        fn request_existing(&self, mut request: Value) -> Result<Value, String> {
            let rx = {
                let mut host = self.0.lock().unwrap();
                let Some(h) = host.as_mut() else { return Ok(Value::Null) };
                if !matches!(h.child.try_wait(), Ok(None)) {
                    *host = None;
                    return Ok(Value::Null);
                }
                h.seq += 1;
                request["seq"] = json!(h.seq);
                let (tx, rx) = mpsc::channel();
                h.pending.lock().unwrap().insert(h.seq, tx);
                writeln!(h.stdin, "{request}").map_err(|_| "本机设备程序已停止")?;
                rx
            };
            rx.recv_timeout(Duration::from_secs(60))
                .map_err(|_| "本机设备程序未响应".to_string())?
        }

        /// Stops the device; plugins keep running.
        pub fn stop(&self) {
            let _ = self.request_existing(json!({ "op": "stop" }));
        }

        /// Ends the host process with the client.
        pub fn shutdown(&self) {
            if let Some(mut h) = self.0.lock().unwrap().take() {
                drop(h.stdin);
                for _ in 0..50 {
                    if !matches!(h.child.try_wait(), Ok(None)) {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                let _ = h.child.kill();
                let _ = h.child.wait();
            }
        }
    }
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use std::{
        ffi::{CStr, CString, c_char, c_void},
        sync::{Mutex, OnceLock},
    };

    type Call = unsafe extern "C" fn(*const c_char) -> *mut c_char;
    type Get = unsafe extern "C" fn() -> *mut c_char;
    type Void = unsafe extern "C" fn();
    type Free = unsafe extern "C" fn(*mut c_char);

    struct Lib {
        start: Call,
        status: Get,
        stop: Void,
        free: Free,
    }

    // Loaded on first use so a missing library only disables the device.
    fn lib() -> Result<&'static Lib, String> {
        static LIB: OnceLock<Result<Lib, String>> = OnceLock::new();
        LIB.get_or_init(|| unsafe {
            let handle = libc::dlopen(c"libanypathnode.so".as_ptr(), libc::RTLD_NOW);
            if handle.is_null() {
                return Err("本机设备组件缺失，请重新安装".into());
            }
            let sym = |name: &CStr| {
                let p = libc::dlsym(handle, name.as_ptr());
                if p.is_null() { Err(String::from("本机设备组件不完整")) } else { Ok(p) }
            };
            Ok(Lib {
                start: std::mem::transmute::<*mut c_void, Call>(sym(c"AnyPathNodeStart")?),
                status: std::mem::transmute::<*mut c_void, Get>(sym(c"AnyPathNodeStatus")?),
                stop: std::mem::transmute::<*mut c_void, Void>(sym(c"AnyPathNodeStop")?),
                free: std::mem::transmute::<*mut c_void, Free>(sym(c"AnyPathFree")?),
            })
        })
        .as_ref()
        .map_err(Clone::clone)
    }

    fn take(lib: &Lib, p: *mut c_char) -> Value {
        if p.is_null() {
            return Value::Null;
        }
        let v = unsafe { serde_json::from_slice(CStr::from_ptr(p).to_bytes()).unwrap_or(Value::Null) };
        unsafe { (lib.free)(p) };
        v
    }

    fn call(f: Call, lib: &Lib, arg: &Value) -> Result<Value, String> {
        let arg = CString::new(arg.to_string()).map_err(|_| "参数无效")?;
        let v = take(lib, unsafe { f(arg.as_ptr()) });
        match v.get("error").and_then(Value::as_str) {
            Some(e) => Err(e.to_string()),
            None => Ok(v),
        }
    }

    /// Origin of the running node; the Go library holds the node itself.
    #[derive(Default)]
    pub struct Node(Mutex<Option<String>>);

    impl Node {
        pub fn start(
            &self,
            _app: &AppHandle,
            origin: String,
            dir: PathBuf,
            credential: Option<Credential>,
            _publish: bool,
        ) -> Result<Value, String> {
            let lib = lib()?;
            let mut active = self.0.lock().unwrap();
            if active.as_deref() == Some(origin.as_str()) && credential.is_none() {
                let last = take(lib, unsafe { (lib.status)() });
                if !last.is_null() {
                    return Ok(last);
                }
            }
            unsafe { (lib.stop)() };
            *active = None;
            if credential.is_none() && !dir.join("device.json").exists() {
                return Ok(Value::Null);
            }
            std::fs::create_dir_all(&dir).map_err(|_| "无法创建设备目录")?;
            let first = call(lib.start, lib, &start_line(&dir, &origin, String::new(), credential, false))?;
            *active = Some(origin);
            Ok(first)
        }

        pub fn status(&self) -> Value {
            match lib() {
                Ok(lib) => take(lib, unsafe { (lib.status)() }),
                Err(_) => Value::Null,
            }
        }

        pub fn stop(&self) {
            if let Ok(lib) = lib() {
                unsafe { (lib.stop)() };
            }
            *self.0.lock().unwrap() = None;
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn proxy_addresses() {
        let list = || vec![json!({"enabled": true}), json!({"network": "direct"}), json!({"network": "proxy"})];
        let choices = |address| {
            with_proxy(list(), address)
                .iter()
                .map(|p| p["network"].as_str().map(String::from))
                .collect::<Vec<_>>()
        };
        let some = |s: &str| Some(s.to_string());
        assert_eq!(choices("http://127.0.0.1:7890"), [None, some("direct"), some("http://127.0.0.1:7890")]);
        assert_eq!(choices(""), [None, some("direct"), some("proxy")]);
    }
}
