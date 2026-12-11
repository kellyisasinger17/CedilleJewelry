"""Stage public site assets only; audit reports and source tooling stay private."""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "dist"

def build():
    # dist is generated output, never the source site.
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir()
    for page in ROOT.glob("*.html"):
        shutil.copy2(page, OUTPUT / page.name)
    for name in ("css", "js", "images"):
        shutil.copytree(ROOT / name, OUTPUT / name)
    for name in ("robots.txt", "sitemap.xml", "_redirects", "_headers", "favicon.ico"):
        source = ROOT / name
        if source.is_file():
            shutil.copy2(source, OUTPUT / name)

if __name__ == "__main__":
    build()
