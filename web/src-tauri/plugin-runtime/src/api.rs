use super::*;
use reqwest::Method;
use reqwest::blocking::Client;
use std::{io::Read, net::SocketAddr};

pub(super) struct Local {
    client: Client,
    base: String,
    key: String,
}
impl Local {
    pub(super) fn new(addr: SocketAddr, key: &str) -> Result<Self> {
        let client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(3))
            .build()
            .map_err(|_| "无法建立本机连接")?;
        Ok(Self {
            client,
            base: format!("http://{addr}/rest"),
            key: key.into(),
        })
    }
    fn call(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Value> {
        let mut req = self
            .client
            .request(method, format!("{}{path}", self.base))
            .header("X-API-Key", &self.key);
        if let Some(v) = body {
            req = req.json(v);
        }
        let resp = req.send().map_err(|_| "无法连接本机同步服务")?;
        if !resp.status().is_success() {
            return Err("同步服务拒绝请求，请检查设备 ID 和文件夹配置");
        }
        if body.is_some() {
            return Ok(Value::Null);
        }
        serde_json::from_reader(resp.take(4 * 1024 * 1024)).map_err(|_| "无法读取同步状态")
    }
    fn get(&self, path: &str) -> Result<Value> {
        self.call(Method::GET, path, None)
    }
    pub(super) fn ready(&self) -> bool {
        self.get("/system/status").is_ok()
    }
    pub(super) fn shutdown(&self) {
        let _ = self.call(Method::POST, "/system/shutdown", Some(&json!({})));
    }
    fn list(&self, kind: &str) -> Result<Vec<Value>> {
        match self.get(&format!("/config/{kind}"))? {
            Value::Array(items) => Ok(items),
            _ => Err("读取配置失败"),
        }
    }
    pub(super) fn status(&self) -> Result<Value> {
        let id = self.get("/system/status")?["myID"].clone();
        let conn = self.get("/system/connections")?;
        let peers: Vec<_> = self
            .list("devices")?
            .into_iter()
            .filter(|d| d["deviceID"] != id)
            .map(|d| {
                let key = d["deviceID"].as_str().unwrap_or_default();
                json!({
                  "name":d["name"],"id":key,
                  "online":conn["connections"][key]["connected"]==true
                })
            })
            .collect();
        let mut folders = Vec::new();
        for f in self.list("folders")? {
            let name = f["id"].as_str().ok_or("文件夹标识错误")?;
            valid_folder(name)?;
            let db = if f["paused"] == true {
                Value::Null
            } else {
                self.get(&format!("/db/status?folder={name}"))
                    .unwrap_or_default()
            };
            let total = db["globalBytes"].as_u64().unwrap_or_default();
            let remaining = db["needBytes"].as_u64().unwrap_or_default();
            folders.push(json!({"id":name,"mode":f["type"],"path":f["path"],"paused":f["paused"],
                "state":db["state"],"errors":db["errors"],"total":total,"remaining":remaining,
                "pending":db["needTotalItems"],"peer":f["devices"].as_array().and_then(|ds|ds.iter().find(|d|d["deviceID"]!=id)).map(|d|&d["deviceID"])}));
        }
        Ok(
            json!({"running":true,"version":artifact::current()?.version,"id":id,"peers":peers,"folders":folders,
            "received":conn["total"]["inBytesTotal"],"sent":conn["total"]["outBytesTotal"]}),
        )
    }
    pub(super) fn perform(&self, app: &Path, op: Action) -> Result<Value> {
        let reveal = matches!(op, Action::Reveal { .. });
        match op {
            Action::Pair { peer, name } => {
                let peer = peer.trim().to_ascii_uppercase();
                if peer.len() != 63
                    || peer.split('-').count() != 8
                    || !peer.split('-').all(|s| {
                        s.len() == 7
                            && s.bytes()
                                .all(|b| b.is_ascii_uppercase() || (b'2'..=b'7').contains(&b))
                    })
                {
                    return Err("请粘贴完整的 Syncthing 设备 ID");
                }
                if name.trim().is_empty() || name.len() > 128 {
                    return Err("请填写设备名称");
                }
                if self.list("devices")?.iter().any(|d| d["deviceID"] == peer) {
                    return Err("设备已存在或为本机");
                }
                let mut device = self.get("/config/defaults/device")?;
                device["deviceID"] = json!(peer);
                device["name"] = json!(name.trim());
                self.call(Method::POST, "/config/devices", Some(&device))?;
            }
            Action::Add {
                peer,
                folder,
                path,
                mode,
            } => {
                valid_folder(&folder)?;
                if !matches!(mode.as_str(), "sendreceive" | "sendonly" | "receiveonly") {
                    return Err("同步方向无效");
                }
                let id = self.get("/system/status")?["myID"].clone();
                if id == peer || !self.list("devices")?.iter().any(|d| d["deviceID"] == peer) {
                    return Err("请先添加对方设备");
                }
                let real = folder_path(app, &path)?;
                let folders = self.list("folders")?;
                if folders.len() >= 64 {
                    return Err("最多支持 64 个文件夹");
                }
                for f in folders {
                    if f["id"] == folder {
                        return Err("文件夹 ID 已使用");
                    }
                    if let Some(p) = f["path"].as_str()
                        && let Ok(p) = Path::new(p).canonicalize()
                        && overlaps(&p, &real)
                    {
                        return Err("与现有同步目录重叠");
                    }
                }
                let mut obj = self.get("/config/defaults/folder")?;
                obj["id"] = json!(folder);
                obj["label"] = json!(folder);
                obj["path"] = json!(path);
                obj["type"] = json!(mode);
                obj["devices"] = json!([{"deviceID":id},{"deviceID":peer}]);
                self.call(Method::POST, "/config/folders", Some(&obj))?;
            }
            Action::Pause { folder, paused } => {
                valid_folder(&folder)?;
                self.call(
                    Method::PATCH,
                    &format!("/config/folders/{folder}"),
                    Some(&json!({"paused":paused})),
                )?;
            }
            Action::Conflicts { folder } | Action::Reveal { folder } => {
                let f = self
                    .list("folders")?
                    .into_iter()
                    .find(|f| f["id"] == folder)
                    .ok_or("目录不存在")?;
                let dir = folder_path(app, Path::new(f["path"].as_str().ok_or("目录丢失")?))?;
                if !reveal {
                    return conflicts(&dir);
                }
                #[cfg(windows)]
                let mut cmd = Command::new("explorer.exe");
                #[cfg(target_os = "macos")]
                let mut cmd = Command::new("/usr/bin/open");
                #[cfg(target_os = "linux")]
                let mut cmd = Command::new("xdg-open");
                let mut child = cmd
                    .arg(f["path"].as_str().ok_or("目录丢失")?)
                    .spawn()
                    .map_err(|_| "请手动打开同步目录")?;
                thread::spawn(move || {
                    let _ = child.wait();
                });
            }
            _ => return Err("不支持该操作"),
        }
        self.status()
    }
}

fn valid_folder(id: &str) -> Result<()> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        return Err("文件夹 ID 请使用 1 至 64 位英文字母、数字、下划线或短横线");
    }
    Ok(())
}

// Scan only on request. Do not follow symlinks or return file contents.
fn conflicts(root: &Path) -> Result<Value> {
    let mut dirs = vec![root.to_path_buf()];
    let mut files = Vec::new();
    let mut count = 0;
    let mut partial = false;
    'scan: while let Some(dir) = dirs.pop() {
        let Ok(entries) = fs::read_dir(dir) else {
            partial = true;
            continue;
        };
        for item in entries {
            count += 1;
            if count > 50000 || files.len() >= 100 {
                partial = true;
                break 'scan;
            }
            let Ok(item) = item else {
                partial = true;
                continue;
            };
            let Ok(kind) = item.file_type() else {
                partial = true;
                continue;
            };
            #[cfg(windows)]
            if item.metadata().map_or(true, |m| linked(&m)) {
                continue;
            }
            if kind.is_dir() && item.file_name() != ".stversions" && item.file_name() != ".stfolder"
            {
                dirs.push(item.path());
            } else if kind.is_file()
                && item
                    .file_name()
                    .to_string_lossy()
                    .contains(".sync-conflict-")
            {
                files.push(
                    item.path()
                        .strip_prefix(root)
                        .map_err(|_| "目录错误")?
                        .to_string_lossy()
                        .into_owned(),
                );
            }
        }
    }
    Ok(json!({"files":files,"partial":partial}))
}

#[cfg(test)]
impl Local {
    pub(super) fn connect(&self, peer: &str, other: &Self) {
        let listen = other.get("/config/options").unwrap()["listenAddresses"].clone();
        assert!(listen[0].as_str().unwrap().starts_with("tcp://127.0.0.1:"));
        self.call(
            Method::PATCH,
            &format!("/config/devices/{peer}"),
            Some(&json!({"addresses":listen})),
        )
        .unwrap();
    }
}
