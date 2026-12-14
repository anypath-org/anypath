"""Check the complete local client set before sharing installation links."""
from pathlib import Path
import hashlib
import re
import sys
import zipfile

root = Path(sys.argv[1])
version = sys.argv[2]
if not re.fullmatch(r"(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){2}(-beta\.([1-9]|[1-8]\d|9[0-8]))?", version):
    raise SystemExit("invalid version")
checks = []
for os, arches, formats in [
    ("macOS", ["x64", "arm64"], ["dmg"]),
    ("Linux", ["x64", "arm64"], ["AppImage", "deb"]),
    ("Windows", ["arm64"], ["exe"]),
    ("Android", ["arm64"], ["apk"]),
]:
    for arch in arches:
        for fmt in formats:
            name = f"AnyPath-{version}-{os}-{arch}.{fmt}"
            path = root / name
            if not path.is_file() or path.stat().st_size < 1024 * 1024:
                raise SystemExit(f"Missing or truncated {name}")
            with path.open("rb") as f:
                header = f.read(32)
                f.seek(-512, 2)
                footer = f.read(4)
                f.seek(0)
                digest = hashlib.file_digest(f, "sha256").hexdigest()
            valid = {
                "deb": header.startswith(b"!<arch>\n"),
                "AppImage": header.startswith(b"\x7fELF") and header[8:11] == b"AI\x02"
                and int.from_bytes(header[18:20], "little") == (62 if arch == "x64" else 183),
                "dmg": footer == b"koly",
                "exe": header.startswith(b"MZ"),
                "apk": header.startswith(b"PK"),
            }
            if not valid[fmt]:
                raise SystemExit(f"Invalid format or architecture {name}")
            if fmt == "apk":
                with zipfile.ZipFile(path) as apk:
                    if apk.testzip() or "AndroidManifest.xml" not in apk.namelist() or not any(
                        n.startswith("lib/arm64-v8a/") and n.endswith(".so") for n in apk.namelist()
                    ):
                        raise SystemExit(f"Invalid APK {name}")
            checks.append(f"{digest}  {name}\n")
(root / "SHA256SUMS.txt").write_text("".join(checks))
