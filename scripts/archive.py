"""Package only approved artifacts. A versioned folder keeps old releases intact."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import json
import re
import tempfile

root = Path(__file__).resolve().parents[1]
out = root / "publish"
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    raise ValueError("版本号格式不符")
notes = (root / "docs" / "releases" / (version + ".md")).read_text(encoding="utf-8").strip()
if not notes or len(notes) > 8000:
    raise ValueError("发布说明应在 1 到 8000 字之间")
target = out / ("v" + version)
if target.exists():
    raise FileExistsError("已存在同版本发布目录，请先核对旧版")

files = {
    "同桌.exe": out / "同桌.exe",
    "第三方许可.txt": out / "第三方许可.txt",
    "使用说明.md": root / "README.md",
    "docs/lobby.png": root / "docs/lobby.png",
    "docs/wolf.png": root / "docs/wolf.png",
}
def digest(path):
    return sha256(path.read_bytes()).hexdigest()
checks = {name: digest(path) for name, path in files.items()}
for line in (out / "SHA256SUMS.txt").read_text(encoding="utf-8").splitlines():
    expected, name = line.split("  ", 1)
    if name in ("同桌.exe", "第三方许可.txt") and checks[name] != expected:
        raise ValueError("打包前校验失败 " + name)
if not all(p.stat().st_size > 0 for p in files.values()):
    raise ValueError("存在空文件")
with tempfile.TemporaryDirectory(dir=out) as temp:
    package = Path(temp) / "Roundtable-win-x64.zip"
    with ZipFile(package, "x", compression=ZIP_DEFLATED, compresslevel=5) as bundle:
        for name, path in files.items():
            bundle.write(path, name)
        bundle.writestr("SHA256SUMS.txt", "".join(f"{h}  {name}\n" for name, h in checks.items()))
    with ZipFile(package) as bundle:
        if set(bundle.namelist()) != set(files) | {"SHA256SUMS.txt"} or bundle.testzip():
            raise ValueError("压缩包目录或 CRC 不符")
        for name, expected in checks.items():
            if sha256(bundle.read(name)).hexdigest() != expected:
                raise ValueError("压缩后校验失败 " + name)
    checksum = digest(package)
    target.mkdir()
    package.rename(target / package.name)
    with (target / "SHA256SUMS.txt").open("x", encoding="utf-8", newline="\n") as output:
        output.write(f"{checksum}  {package.name}\n{checks['同桌.exe']}  同桌.exe\n")
    manifest = dict(version=version, name=package.name, size=(target / package.name).stat().st_size,
                    sha256=checksum, notes=notes)
    with (target / "Roundtable-update.json").open("x", encoding="utf-8", newline="\n") as output:
        json.dump(manifest, output, ensure_ascii=False, indent=2)
        output.write("\n")
    print(version, package.name, (target / package.name).stat().st_size, checksum)
