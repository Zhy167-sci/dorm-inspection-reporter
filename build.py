"""Build the self-contained, offline HTML from the files in this checkout."""
import base64
import html
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "dist" / "dorm-inspection-reporter.html"
SCRIPT = re.compile(r'<script src="((?:vendor/)?[\w.-]+\.js)"></script>')


def inline_script(match):
    name = match.group(1)
    path = ROOT / name
    if name.startswith("vendor/"):
        # Using a data URL preserves every byte, including HTML-like strings in SheetJS.
        payload = base64.b64encode(path.read_bytes()).decode("ascii")
        return f'<script data-source="{name}" src="data:text/javascript;base64,{payload}"></script>'
    code = path.read_text(encoding="utf-8-sig")
    code = re.sub(r"</script", lambda m: r"<\/" + m.group()[2:], code, flags=re.I)
    return f'<script data-source="{name}">\n{code}\n</script>'


def main():
    page = SCRIPT.sub(inline_script, (ROOT / "index.html").read_text(encoding="utf-8"))
    stylesheet = '<link rel="stylesheet" href="campus.css">'
    artwork = 'src="assets/campus-header.webp"'
    if page.count(stylesheet) != 1 or page.count(artwork) != 1:
        raise ValueError("Check campus stylesheet and header artwork paths in index.html")
    page = page.replace(stylesheet, '<style>\n' + (ROOT / "campus.css").read_text(encoding="utf-8") + '\n</style>')
    page = page.replace('<link rel="stylesheet" href="filter.css">', '<style>\n' + (ROOT / "filter.css").read_text(encoding="utf-8") + '\n</style>')
    image = base64.b64encode((ROOT / "assets/campus-header.webp").read_bytes()).decode("ascii")
    page = page.replace(artwork, f'src="data:image/webp;base64,{image}"')
    if "<script src=" in page or page.count("<!-- LICENSE_NOTICES -->") != 1:
        raise ValueError("Check script paths and the license placeholder in index.html")
    sources = [ROOT / "LICENSE", ROOT / "THIRD_PARTY_NOTICES.md"]
    sources.extend(sorted((ROOT / "vendor" / "licenses").glob("*.txt")))
    notices = "\n\n".join(p.name + "\n" + p.read_text(encoding="utf-8-sig") for p in sources)
    page = page.replace("<!-- LICENSE_NOTICES -->", '<template id="licenses"><pre>' + html.escape(notices) + '</pre></template>')
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_bytes(page.encode("utf-8"))
    print(OUTPUT.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()
