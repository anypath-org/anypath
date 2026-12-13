"""Generate the native component catalog from a local upstream release directory."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import zipfile

root = Path(sys.argv[1])
version = sys.argv[2]
with tempfile.TemporaryDirectory() as tmp:
    signed = Path(tmp) / "signed.txt"
    signatures = subprocess.check_output([
        "sqv", "--keyring", str(root / "release-key.gpg"), "--cleartext",
        "--output", str(signed), str(root / "sha256sum.txt.asc"),
    ], text=True)
    if "FBA2E162F2F44657B38F0309E5665F9BD5970C47" not in signatures.splitlines():
        raise SystemExit("Unexpected Syncthing signer")
    sums = {name: sha for sha, name in map(str.split, signed.read_text().strip().splitlines())}
catalog = {}
for os in ["linux", "macos", "windows"]:
    for arch in ["amd64", "arm64"]:
        base = f"syncthing-{os}-{arch}-{version}"
        asset = base + (".tar.gz" if os == "linux" else ".zip")
        entry = base + ("/syncthing.exe" if os == "windows" else "/syncthing")
        path = root / asset
        if hashlib.sha256(path.read_bytes()).hexdigest() != sums[asset]:
            raise SystemExit(f"Invalid archive {asset}")
        if os == "linux":
            with tarfile.open(path) as archive:
                data = archive.extractfile(entry).read()
        else:
            with zipfile.ZipFile(path) as archive:
                data = archive.read(entry)
        catalog[f"{os}-{arch}"] = dict(
            version=version, asset=asset, entry=entry, archive=sums[asset],
            binary=hashlib.sha256(data).hexdigest(),
        )
print(json.dumps(catalog, indent=2))
