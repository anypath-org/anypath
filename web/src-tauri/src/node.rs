// Device of the official account. It keeps the tunnel, joins the private
// network, serves shared directories and offers a token-protected local
// proxy (docs/decisions/0009-device-mesh.md). Desktops run
// `anypath-agent node` as a child process; Android loads the Go library
// libanypathnode.so and runs the node only while the app is in front.
use serde_json::{Value, json};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

#[derive(serde::Deserialize, serde::Serialize)]
pub struct Credential {
    id: String,
    credential: String,
}

#[derive(serde::Deserialize, serde::Serialize)]
pub struct Share {
    name: String,
    path: String,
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

// Desktop downloads stay where paired download devices kept them, so files
// from earlier versions remain visible.
fn start_line(app: &AppHandle, dir: &PathBuf, origin: &str, proxy: String, credential: Option<Credential>) -> Value {
    let downloads = if cfg!(desktop) {
        app.path()
            .app_local_data_dir()
            .ok()
            .map(|d| d.join("downloads").join(crate::workspace::hash(origin)))
    } else {
        None
    };
    json!({ "server": origin, "dir": dir, "proxy": proxy, "credential": credential, "downloads": downloads })
}

/// Starts the device for an account server. A credential replaces the stored
/// one; without it the stored credential is used, and null is returned when
/// this client has none. Returns the first report.
#[tauri::command]
pub fn node_start(
    app: AppHandle,
    node: State<Node>,
    server: String,
    credential: Option<Credential>,
) -> Result<Value, String> {
    let origin = origin_of(&server)?;
    let dir = node_dir(&app, &origin)?;
    node.start(&app, origin, dir, credential)
}

/// Latest report of the running device, or null.
#[tauri::command]
pub fn node_status(node: State<Node>) -> Value {
    node.status()
}

/// Replaces the shared directories. Returns the new report, or null when it
/// arrives later as a "node" event (desktop).
#[tauri::command]
pub fn node_shares(node: State<Node>, shares: Vec<Share>) -> Result<Value, String> {
    node.shares(shares)
}

/// Sets the download service of the running device: an rclone remote
/// name with optional directories, or null to switch it off. Desktop only.
#[tauri::command]
pub fn node_cloud(node: State<Node>, cloud: Option<Value>) -> Result<(), String> {
    node.cloud(cloud)
}

/// Stops the device. With forget, its credential and network state are
/// removed (logout, account switch, revocation); shared directories stay.
#[tauri::command]
pub fn node_stop(app: AppHandle, node: State<Node>, server: String, forget: bool) -> Result<(), String> {
    let origin = origin_of(&server)?;
    node.stop();
    if forget {
        forget_device(&node_dir(&app, &origin)?);
    }
    Ok(())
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
            "android" => "Android 手机".into(),
            "macos" => "Mac".into(),
            "windows" => "Windows 电脑".into(),
            _ => "Linux 电脑".into(),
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
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Node>().start(&app, origin, dir, credential)
    })
    .await
    .map_err(|_| "本机设备未能启动".to_string())?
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
        node.stop();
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
        io::{BufRead, BufReader, Write},
        process::{Child, ChildStdin, Command, Stdio},
        sync::{Arc, Mutex},
    };
    use tauri::Emitter;

    #[derive(Default)]
    pub struct Node(Mutex<Option<Running>>);

    struct Running {
        origin: String,
        child: Child,
        stdin: ChildStdin,
        last: Arc<Mutex<Value>>,
    }

    fn stop_locked(active: &mut Option<Running>) {
        if let Some(mut r) = active.take() {
            drop(r.stdin);
            let _ = r.child.wait();
        }
    }

    impl Node {
        pub fn start(
            &self,
            app: &AppHandle,
            origin: String,
            dir: PathBuf,
            credential: Option<Credential>,
        ) -> Result<Value, String> {
            let mut active = self.0.lock().unwrap();
            if let Some(r) = active.as_mut() {
                if r.origin == origin && credential.is_none() && matches!(r.child.try_wait(), Ok(None)) {
                    return Ok(r.last.lock().unwrap().clone());
                }
            }
            stop_locked(&mut active);
            if credential.is_none() && !dir.join("device.json").exists() {
                return Ok(Value::Null);
            }
            std::fs::create_dir_all(&dir).map_err(|_| "无法创建设备目录")?;
            let binary = std::env::current_exe()
                .map_err(|_| "无法定位程序")?
                .with_file_name(format!("anypath-agent{}", std::env::consts::EXE_SUFFIX));
            let mut cmd = Command::new(binary);
            cmd.arg("node")
                .env_remove("AGENT_KEY")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            let mut child = cmd.spawn().map_err(|_| "未能启动本机设备，请检查安装包")?;
            let mut stdin = child.stdin.take().ok_or("设备启动中断")?;
            #[cfg(windows)]
            let proxy = {
                let net = app.state::<crate::proxy::Network>();
                if net.proxy.enabled { net.proxy.address.clone() } else { String::new() }
            };
            #[cfg(not(windows))]
            let proxy = String::new();
            if writeln!(stdin, "{}", start_line(app, &dir, &origin, proxy, credential)).is_err() {
                let _ = child.kill();
                let _ = child.wait();
                return Err("设备启动中断".into());
            }
            let mut lines = BufReader::new(child.stdout.take().ok_or("设备启动中断")?).lines();
            let first: Value = match lines.next() {
                Some(Ok(l)) => serde_json::from_str(&l).unwrap_or(Value::Null),
                _ => Value::Null,
            };
            if let Some(e) = first.get("error").and_then(Value::as_str) {
                let _ = child.wait();
                return Err(e.to_string());
            }
            if first.get("status").is_none() {
                let _ = child.kill();
                let _ = child.wait();
                return Err("本机设备未能启动".into());
            }
            let last = Arc::new(Mutex::new(first.clone()));
            let shared = last.clone();
            let handle = app.clone();
            std::thread::spawn(move || {
                for line in lines.map_while(Result::ok) {
                    let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
                    if v.get("status").is_some() || v.get("revoked").is_some() {
                        *shared.lock().unwrap() = v.clone();
                    }
                    let _ = handle.emit("node", v);
                }
                let _ = handle.emit("node", json!({ "stopped": true }));
            });
            *active = Some(Running { origin, child, stdin, last });
            Ok(first)
        }

        pub fn status(&self) -> Value {
            let mut active = self.0.lock().unwrap();
            if let Some(r) = active.as_mut() {
                let last = r.last.lock().unwrap().clone();
                if matches!(r.child.try_wait(), Ok(None)) || last.get("revoked").is_some() {
                    return last;
                }
                *active = None;
            }
            Value::Null
        }

        pub fn shares(&self, shares: Vec<Share>) -> Result<Value, String> {
            let mut active = self.0.lock().unwrap();
            let r = active.as_mut().ok_or("本机设备未运行")?;
            writeln!(r.stdin, "{}", json!({ "shares": shares })).map_err(|_| "本机设备已停止")?;
            Ok(Value::Null)
        }

        pub fn cloud(&self, cloud: Option<Value>) -> Result<(), String> {
            let mut active = self.0.lock().unwrap();
            let r = active.as_mut().ok_or("本机设备未运行")?;
            writeln!(r.stdin, "{}", json!({ "cloud": cloud })).map_err(|_| "本机设备已停止")?;
            Ok(())
        }

        pub fn stop(&self) {
            stop_locked(&mut self.0.lock().unwrap());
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
        shares: Call,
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
                shares: std::mem::transmute::<*mut c_void, Call>(sym(c"AnyPathNodeShares")?),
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
            let first = call(lib.start, lib, &start_line(_app, &dir, &origin, String::new(), credential))?;
            *active = Some(origin);
            Ok(first)
        }

        pub fn status(&self) -> Value {
            match lib() {
                Ok(lib) => take(lib, unsafe { (lib.status)() }),
                Err(_) => Value::Null,
            }
        }

        pub fn shares(&self, shares: Vec<Share>) -> Result<Value, String> {
            let lib = lib()?;
            call(lib.shares, lib, &json!(shares))
        }

        pub fn cloud(&self, _cloud: Option<Value>) -> Result<(), String> {
            Err("手机不能作为下载设备".into())
        }

        pub fn stop(&self) {
            if let Ok(lib) = lib() {
                unsafe { (lib.stop)() };
            }
            *self.0.lock().unwrap() = None;
        }
    }
}
