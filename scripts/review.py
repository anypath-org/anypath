"""Create a deterministic, source-only AnyPath review bundle."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import zipfile
from urllib.parse import urlsplit

os.chdir(Path(__file__).resolve().parents[1])
version = json.loads(Path("package.json").read_text())["version"]
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(-beta\.[1-9][0-9]?)?", version):
    raise ValueError("版本号错误")
prefix = "anypath-" + version + "-review"
out = Path("bin/review")
out.mkdir(parents=True, exist_ok=True)
windows = "web/src-tauri/tauri.windows.conf.json"
settings = json.loads(Path(windows).read_text())["plugins"]["updater"]
host = urlsplit(settings["endpoints"][0]).hostname
placeholder = "anypath.invalid"
identifier = json.loads(Path("web/src-tauri/tauri.conf.json").read_text())["identifier"]
paths = Path("scripts/source-files.txt").read_text().splitlines()
deny = {"node_modules", "bin", "target", ".git", "dist", ".env", "rclone.conf", "downloads", "gen"}
forbidden = re.compile(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?i:untrusted comment: minisign encrypted secret [k]ey)|/home/[^/\s]+/code/|git@[^ \n]+\.git\b")
archive = out / (prefix + ".zip")
with zipfile.ZipFile(archive.with_suffix(".tmp"), "w") as bundle:
    for name in sorted(set(paths)):
        path = Path(name)
        if (not path.is_file() or path.is_absolute() or ".." in path.parts
                or deny.intersection(path.parts) or path.resolve() != Path.cwd() / path
                or path.suffix.lower() in {".db",".key",".pem",".exe",".log",".p12",".pfx",".zip"}
                or path.name.startswith(".env") and name != ".env.example"):
            raise ValueError("源码清单包含不支持的文件 " + name)
        raw = path.read_bytes()
        if path.suffix not in {".png",".ico",".icns"}:
            text = raw.decode("utf-8").replace(identifier, "org.anypath.app")
            if name in {windows, "scripts/windows-release.test.mjs", "scripts/update-release.test.mjs", "scripts/publish-updates.sh", "deploy/anypath.nginx.conf"}:
                text = text.replace(host, placeholder)
            if name in {"scripts/package-client.sh", "scripts/windows-build.sh"}:
                text = text.replace("https://space.anypath.org", "")
            if name == windows:
                result = json.loads(text)
                result["plugins"]["updater"]["pubkey"] = ""
                text = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
            raw = text.encode()
            if forbidden.search(raw) or (settings["pubkey"] and settings["pubkey"].encode() in raw):
                raise ValueError("需要人工检查 " + name)
        info = zipfile.ZipInfo(prefix + "/" + name)
        info.create_system = 3
        mode = 0o755 if path.stat().st_mode & stat.S_IXUSR else 0o644
        info.external_attr = (stat.S_IFREG | mode) << 16
        bundle.writestr(info, raw, compress_type=zipfile.ZIP_DEFLATED)
archive.with_suffix(".tmp").replace(archive)
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(".zip.sha256").write_text(checksum + "  " + archive.name + "\n")
print(archive, checksum)
