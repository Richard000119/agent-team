#!/usr/bin/env python
"""Render the v0.6 cockpit prototype to PNG.

Usage:
    python render.py [out_dir]       # render all states
    python render.py --check [dir]   # assert shots/ matches current source

The cockpit is a fixed-viewport product: its sheet is a viewport screenshot,
which is itself the assertion that everything fits one screen. Drill-downs
are captured with the dialog open over the cockpit. The archive is a scroll
product and uses the capture sheet (full page, disclosures expanded).
"""
import asyncio
import pathlib
import shutil
import sys
import tempfile

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent
CHECK = "--check" in sys.argv
argv = [a for a in sys.argv[1:] if not a.startswith("--")]
OUT = pathlib.Path(argv[0]) if argv else ROOT / "shots"
OUT.mkdir(parents=True, exist_ok=True)

# (html, output name, width, height, full_page, dialog id to open)
PAGES = [
    ("index.html",   "01-指挥舱",         1687, 1050, False, None),
    ("index.html",   "02-钻取-任务看板",   1687, 1050, False, "m-tasks"),
    ("index.html",   "03-钻取-执行详情",   1687, 1050, False, "m-exec"),
    ("index.html",   "04-钻取-决策链",     1687, 1050, False, "m-chain"),
    ("index.html",   "05-钻取-项目矩阵",   1687, 1050, False, "m-portfolio"),
    ("index.html",   "06-钻取-下达",       1687, 1050, False, "m-dispatch"),
    ("archive.html", "07-档案",           1687, 1050, True,  None),
]

CAPTURE_JS = """() => {
    document.body.classList.add('capture');
    for (const d of document.querySelectorAll('details')) d.open = true;
}"""


async def render(browser, out_dir: pathlib.Path) -> list:
    written = []
    for src, name, w, h, full, modal in PAGES:
        path = ROOT / src
        if not path.exists():
            print(f"SKIP  {src} (missing)")
            continue
        page = await browser.new_page(viewport={"width": w, "height": h},
                                      device_scale_factor=2)
        await page.goto(path.as_uri())
        if full:
            await page.evaluate(CAPTURE_JS)
        if modal:
            # management-action disclosures stay CLOSED: default-collapsed is
            # a product red line, and the sheet must show the product state.
            await page.evaluate(f"document.getElementById('{modal}').showModal()")
        await page.wait_for_timeout(400)
        target = out_dir / f"{name}.png"
        await page.screenshot(path=str(target), full_page=full)
        await page.close()
        written.append(target)
    return written


async def main() -> None:
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        try:
            if not CHECK:
                for t in await render(browser, OUT):
                    print(f"OK    {t.name}  ({t.stat().st_size // 1024} KB)")
                return
            tmp = pathlib.Path(tempfile.mkdtemp(prefix="dsh-cockpit-"))
            try:
                fresh = await render(browser, tmp)
                drift = []
                for t in fresh:
                    old = OUT / t.name
                    if not old.exists():
                        drift.append((t.name, "missing"))
                        continue
                    if t.read_bytes() == old.read_bytes():
                        print(f"OK    {t.name}")
                    else:
                        drift.append((t.name, "bytes differ"))
                        print(f"DRIFT {t.name}")
                if drift:
                    print(f"\nFAIL  {len(drift)} screenshot(s) drifted from source.")
                    sys.exit(1)
                print("\nAll screenshots match the current source.")
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        finally:
            await browser.close()


asyncio.run(main())