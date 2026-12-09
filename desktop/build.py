"""Build a per-user x64 Windows MSI. The two verified build inputs are cached locally."""
import hashlib
import os
import shutil
import subprocess
import sys
import uuid
import zipfile
from pathlib import Path
from urllib.request import urlopen


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DIST = ROOT / "dist"
CACHE = DIST / "tool-cache"
PAYLOAD = DIST / "desktop-payload"
VERSION = "1.3.0"


def package(name, version, digest):
    path = CACHE / f"{name}.nupkg"
    if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        url = f"https://api.nuget.org/v3-flatcontainer/{name}/{version}/{name}.{version}.nupkg"
        with urlopen(url, timeout=90) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"Unexpected hash for {name} {version}")
        path.write_bytes(data)
    return zipfile.ZipFile(path)


def main():
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    CACHE.mkdir(exist_ok=True, parents=True)
    (PAYLOAD / "web").mkdir(exist_ok=True, parents=True)
    subprocess.run([sys.executable, str(ROOT / "build.py")], check=True)
    shutil.copyfile(DIST / "dorm-inspection-reporter.html", PAYLOAD / "web/index.html")
    with package("microsoft.web.webview2", "1.0.2903.40",
                 "ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74") as sdk:
        for name in ["Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll"]:
            (PAYLOAD / name).write_bytes(sdk.read("lib/net462/" + name))
        (PAYLOAD / "WebView2Loader.dll").write_bytes(sdk.read("runtimes/win-x64/native/WebView2Loader.dll"))
        for name in ["LICENSE.txt", "NOTICE.txt"]:
            (PAYLOAD / ("WebView2-" + name)).write_bytes(sdk.read(name))
    version_file = CACHE / "Version.cs"
    version_file.write_text(f'[assembly: System.Reflection.AssemblyVersion("{VERSION}.0")]\n', encoding="ascii")
    subprocess.run([str(compiler), "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/codepage:65001",
                    "/reference:System.Drawing.dll", "/reference:System.Windows.Forms.dll", "/reference:System.Web.Extensions.dll",
                    "/reference:Microsoft.VisualBasic.dll", "/reference:Microsoft.Web.WebView2.Core.dll",
                    "/reference:Microsoft.Web.WebView2.WinForms.dll", f"/win32icon:{HERE / 'app.ico'}",
                    f"/win32manifest:{HERE / 'app.manifest'}", "/out:DormInspectionReporter.exe",
                    str(HERE / "Program.cs"), str(HERE / "SaveWorkbook.cs"), str(version_file)], cwd=PAYLOAD, check=True)

    with package("wixsharp.wix.bin", "3.14.1",
                 "e1864fca96756322eaa1d8ac64bb9ec2ca83adcd25b2da08126cab8ad9c681f2") as wix:
        wix.extractall(CACHE / "wix3141")
    wix_bin = CACHE / "wix3141/tools/bin"
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8").strip()
    rtf = license_text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\par\n")
    rtf = "".join(ch if ch.isascii() else "\\u" + str((ord(ch) + 32768) % 65536 - 32768) + "?" for ch in rtf)
    (PAYLOAD / "license.rtf").write_text("{\\rtf1\\ansi\\uc1 " + rtf + "}", encoding="ascii")
    product_id = str(uuid.uuid5(uuid.NAMESPACE_URL, "https://github.com/Zhy167-sci/dorm-inspection-reporter/x64/" + VERSION))
    obj = CACHE / "installer.wixobj"
    target = DIST / f"DormInspectionReporter-{VERSION}-win-x64.msi"
    subprocess.run([str(wix_bin / "candle.exe"), "-nologo", "-arch", "x64", f"-dVersion={VERSION}",
                    f"-dProductId={product_id}", f"-dPayload={PAYLOAD}", f"-dSource={HERE}",
                    "-out", str(obj), str(HERE / "installer.wxs")], check=True)
    subprocess.run([str(wix_bin / "light.exe"), "-nologo", "-cultures:zh-cn", "-ext",
                    str(wix_bin / "WixUIExtension.dll"), "-spdb", "-out", str(target), str(obj)], check=True)
    print(target)


if __name__ == "__main__":
    main()
