"""Check extracted Windows payloads before promoting the signed installer."""
from pathlib import Path
import re
import sys

root = Path(sys.argv[1])
files = [p for p in root.rglob('*') if p.suffix.lower() in {'.exe', '.dll'}]
if not {'AnyPathCommunity.exe','anypath-agent.exe'} <= {p.name for p in files}:
    raise SystemExit('缺失 Windows 主程序或设备程序')
for file in files:
    data = file.read_bytes()
    for raw in (data, data.replace(b'\x00', b'')):
        if re.search(rb'(?i)(?:/home/|/users/|[a-z]:\\users\\|__home_[\w]+_(?:code|projects)_|__users_\w+_\w+_target_)', raw):
            raise SystemExit('安装包包含用户目录标识，请检查路径映射和调试符号 · ' + file.name)
print('安装包路径检查通过')
