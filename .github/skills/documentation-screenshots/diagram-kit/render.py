"""Render generated documentation diagrams (HTML sources) to PNG, light and dark.

Usage (from the repository root):
  python .github/skills/documentation-screenshots/diagram-kit/render.py <source.html> [...]
         [--out DIR] [--suffix _preview_a]

Each source renders twice: as <name>.png and <name>_dark.png, 1920 px wide (rendered at 2x and
downsampled with Lanczos), with the rounded transparent corners from frame.py.
<name> is the source file name without .html. By default the PNGs are written to the parent of
the source's folder, so docs/user-manual/images/_src/foo.html becomes
docs/user-manual/images/foo.png. Use --out (and --suffix) for previews outside the docs folders.

Requires: pip install playwright pillow numpy, then python -m playwright install chromium
(or Microsoft Edge installed).
"""
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
from frame import round_corners  # noqa: E402


def main(argv):
    out_dir, suffix, sources = None, "", []
    i = 0
    while i < len(argv):
        if argv[i] == "--out":
            out_dir, i = Path(argv[i + 1]).resolve(), i + 2
        elif argv[i] == "--suffix":
            suffix, i = argv[i + 1], i + 2
        else:
            sources.append(Path(argv[i]).resolve())
            i += 1
    if not sources:
        sys.exit(__doc__)

    failed = False
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:
            browser = p.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1920, "height": 1000}, device_scale_factor=2)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        for src in sources:
            dest = out_dir or src.parent.parent
            dest.mkdir(parents=True, exist_ok=True)
            for theme in ("light", "dark"):
                errors.clear()
                page.goto(src.as_uri() + ("#dark" if theme == "dark" else ""))
                page.reload()
                page.wait_for_selector("body[data-ready='1']", timeout=15000)
                h = page.evaluate("Math.ceil(document.body.scrollHeight)")
                page.set_viewport_size({"width": 1920, "height": h})
                page.wait_for_timeout(150)
                img = Image.open(_shot(page, h)).convert("RGBA")
                img = img.resize((1920, round(img.height * 1920 / img.width)), Image.LANCZOS)
                out = dest / f"{src.stem}{'_dark' if theme == 'dark' else ''}{suffix}.png"
                round_corners(img).save(out, optimize=True)
                print("wrote", out, img.size)
                if errors:
                    failed = True
                    print("  PAGE ERRORS:", *errors, sep="\n    ")
        browser.close()
    if failed:
        sys.exit(1)


def _shot(page, h):
    import io

    return io.BytesIO(page.screenshot(clip={"x": 0, "y": 0, "width": 1920, "height": h}))


if __name__ == "__main__":
    main(sys.argv[1:])
