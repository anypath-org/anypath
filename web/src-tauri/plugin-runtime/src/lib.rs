use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
mod api;
mod artifact;
#[cfg(test)]
mod tests;
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::Duration,
};

type Result<T> = std::result::Result<T, &'static str>;

#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Start,
    Status,
    Stop,
    Remove {
        purge: bool,
    },
    Pair {
        peer: String,
        name: String,
    },
    Add {
        peer: String,
        folder: String,
        path: PathBuf,
        mode: String,
    },
    Pause {
        folder: String,
        paused: bool,
    },
    Reveal {
        folder: String,
    },
    Conflicts {
        folder: String,
    },
}

pub struct Engine {
    app: PathBuf,
    root: PathBuf,
    session: Option<Session>,
    pub closing: Arc<AtomicBool>,
    pub proxy: Option<String>,
}

struct Session {
    child: Child,
    api: api::Local,
}

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Includes junctions, which are not always reported as symlinks.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn private_dir(path: &Path) -> Result<()> {
    let err = "组件目录不可用";
    fs::create_dir_all(path).map_err(|_| err)?;
    let meta = path.symlink_metadata().map_err(|_| err)?;
    if !meta.is_dir() || linked(&meta) {
        return Err(err);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|_| err)?;
    }
    Ok(())
}

fn overlaps(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    let (a, b) = (
        PathBuf::from(a.to_string_lossy().to_lowercase()),
        PathBuf::from(b.to_string_lossy().to_lowercase()),
    );
    a.starts_with(b.as_os_str()) || b.starts_with(a.as_os_str())
}

fn folder_path(app: &Path, path: &Path) -> Result<PathBuf> {
    let err = "请填写已存在的绝对目录路径";
    if !path.is_absolute() || !path.is_dir() {
        return Err(err);
    }
    let real = path.canonicalize().map_err(|_| err)?;
    if overlaps(&app.canonicalize().map_err(|_| err)?, &real) {
        return Err("同步目录不能包含应用数据，也不能位于应用数据中");
    }
    Ok(real)
}

fn secret() -> Result<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|_| "无法生成本机凭据")?;
    Ok(b.iter().map(|b| format!("{b:02x}")).collect())
}

impl Engine {
    pub fn new(app: &Path) -> Self {
        Self {
            app: app.into(),
            root: app.join("sync-engine"),
            session: None,
            proxy: None,
            closing: Arc::default(),
        }
    }
    fn binary(&self) -> PathBuf {
        self.root.join(if cfg!(windows) {
            "syncthing.exe"
        } else {
            "syncthing"
        })
    }
    fn command(&self, mode: &str) -> Command {
        let mut cmd = Command::new(self.binary());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        for (key, _) in std::env::vars_os() {
            if key.to_string_lossy().to_uppercase().starts_with("ST") {
                cmd.env_remove(key);
            }
        }
        cmd.current_dir(&self.root)
            .arg(mode)
            .arg("--config")
            .arg(self.root.join("identity"))
            .arg("--data")
            .arg(self.root.join("cache"))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        cmd
    }

    fn start(&mut self) -> Result<()> {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        private_dir(&self.root)?;
        let identity = self.root.join("identity");
        private_dir(&identity)?;
        private_dir(&self.root.join("cache"))?;
        artifact::ensure(&self.binary(), self.proxy.as_deref())?;
        if self.closing.load(Ordering::Acquire) {
            return Err("客户端正在退出");
        }
        let config = identity.join("config.xml");
        let err = "无法初始化独立同步配置";
        if !config.exists() {
            let mut init = self
                .command("generate")
                .args(["--gui-user=anypath", "--gui-password=-"])
                .stdin(Stdio::piped())
                .spawn()
                .map_err(|_| err)?;
            let input = writeln!(init.stdin.take().ok_or(err)?, "{}", secret()?);
            if !init.wait().map_err(|_| err)?.success() || input.is_err() {
                return Err(err);
            }
            let xml = fs::read_to_string(&config)
                .map_err(|_| err)?
                .replace(
                    "<crashReportingEnabled>true",
                    "<crashReportingEnabled>false",
                )
                .replace("<urAccepted>0", "<urAccepted>-1");
            #[cfg(test)]
            let xml = xml
                .replace(
                    "<listenAddress>default",
                    &format!(
                        "<listenAddress>tcp://{}",
                        TcpListener::bind("127.0.0.1:0")
                            .unwrap()
                            .local_addr()
                            .unwrap()
                    ),
                )
                .replace("Enabled>true", "Enabled>false");
            fs::write(&config, xml).map_err(|_| err)?;
        }
        let xml = fs::read_to_string(&config).map_err(|_| err)?;
        if !xml.contains("<user>anypath</user>") || !xml.contains("<password>$2") {
            return Err(err);
        }
        let addr = TcpListener::bind("127.0.0.1:0")
            .and_then(|l| l.local_addr())
            .map_err(|_| "本地端口不可用")?;
        let key = secret()?;
        let api = api::Local::new(addr, &key)?;
        // Run the pinned release in single-process mode, without its restart supervisor.
        let child = self
            .command("serve")
            .args([
                "--no-browser",
                "--no-upgrade",
                "--no-restart",
                "--log-file=-",
            ])
            .env("STMONITORED", "true")
            .env("STGUIADDRESS", format!("http://{addr}"))
            .env("STGUIAPIKEY", key)
            .spawn()
            .map_err(|_| "无法启动 Syncthing")?;
        self.session = Some(Session { child, api });
        let session = self.session.as_mut().unwrap();
        for _ in 0..100 {
            if session.child.try_wait().ok().flatten().is_some() {
                break;
            }
            if session.api.ready() {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(100));
        }
        self.stop()?;
        Err("同步服务启动失败，请检查端口和配置后重试")
    }
    pub fn stop(&mut self) -> Result<()> {
        let Some(s) = self.session.as_mut() else {
            return Ok(());
        };
        let err = "无法停止同步服务，请稍后重试";
        if s.child.try_wait().map_err(|_| err)?.is_none() {
            s.api.shutdown();
            for _ in 0..40 {
                if s.child.try_wait().map_err(|_| err)?.is_some() {
                    break;
                }
                thread::sleep(Duration::from_millis(75));
            }
            if s.child.try_wait().map_err(|_| err)?.is_none() {
                s.child.kill().map_err(|_| err)?;
                s.child.wait().map_err(|_| err)?;
            }
        }
        self.session = None;
        Ok(())
    }

    fn remove(&self, purge: bool) -> Result<()> {
        if !self.root.try_exists().map_err(|_| "无法访问组件目录")? {
            return Ok(());
        }
        private_dir(&self.root)?;
        let err = "清理组件失败，请关闭占用文件的程序后重试";
        for path in [
            self.binary(),
            self.root.join("cache"),
            self.root.join("identity"),
        ] {
            if !purge && path.ends_with("identity") {
                continue;
            }
            let meta = match path.symlink_metadata() {
                Ok(m) => m,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                _ => return Err(err),
            };
            if linked(&meta) {
                return Err(err);
            }
            if path == self.binary() {
                fs::remove_file(path)
            } else {
                fs::remove_dir_all(path)
            }
            .map_err(|_| err)?;
        }
        let _ = fs::remove_dir(&self.root);
        Ok(())
    }

    pub fn run(&mut self, action: Action) -> Result<Value> {
        if let Some(s) = &mut self.session
            && s.child.try_wait().map_err(|_| "读取进程失败")?.is_some()
        {
            self.session = None;
        }
        match action {
            Action::Start => {
                if self.session.is_none() {
                    self.start()?;
                }
            }
            Action::Stop => self.stop()?,
            Action::Remove { purge } => {
                self.stop()?;
                self.remove(purge)?;
            }
            Action::Status => {}
            op => {
                return self
                    .session
                    .as_ref()
                    .ok_or("请先启动同步服务")?
                    .api
                    .perform(&self.app, op);
            }
        }
        if let Some(s) = &self.session {
            s.api.status()
        } else {
            Ok(json!({"running":false,"installed":self.binary().is_file()}))
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}
