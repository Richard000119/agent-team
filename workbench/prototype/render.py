#!/usr/bin/env python
"""Render the DSH 团队指挥台 high-fidelity prototype pages to PNG.

Usage:
    python render.py [out_dir]        # render all pages
    python render.py --check [dir]    # assert shots/ matches the current source

`--check` re-renders every page into a scratch directory and compares it
pixel-for-pixel against the committed PNGs.  It exits non-zero when the
screenshots have drifted away from the HTML/CSS, which is how a stale
screenshot gets caught instead of being shipped.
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

# (html file, output name, viewport width, viewport height, full_page)
PAGES = [
    ("01-overview.html",  "01-管理总览",      1687, 1149, True),
    ("02-decisions.html", "02-决策中心",      1687, 1149, True),
    ("03-portfolio.html", "03-项目组合",      1687, 1149, True),
    ("04-execution.html", "04-执行观察",      1687, 1149, True),
    ("05-records.html",   "05-处理记录",      1687, 1149, True),
    ("06-project.html",   "06-当前项目-概览", 1687, 1149, True),
    ("07-project-tasks.html", "07-当前项目-任务看板", 1687, 1149, True),
    ("08-project-agents.html", "08-当前项目-Agent团队", 1687, 1149, True),
]

# The prototype shell is a fixed 100vh app with an inner scroll pane.  On the
# capture sheet that would hide everything below the fold, so we release the
# fixed height and expand every disclosure.
CAPTURE_JS = """() => {
    document.body.classList.add('capture');
    for (const d of document.querySelectorAll('details')) d.open = true;
}"""


async def render(browser, out_dir: pathlib.Path) -> list:
    written = []
    for src, name, w, h, full in PAGES:
        path = ROOT / src
        if not path.exists():
            print(f"SKIP  {src} (missing)")
            continue
        page = await browser.new_page(viewport={"width": w, "height": h},
                                      device_scale_factor=2)
        await page.goto(path.as_uri())
        await page.evaluate(CAPTURE_JS)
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

            # --- staleness check -------------------------------------------
            tmp = pathlib.Path(tempfile.mkdtemp(prefix="dsh-proto-"))
            try:
                fresh = await render(browser, tmp)
                drift = []
                for t in fresh:
                    old = OUT / t.name
                    if not old.exists():
                        drift.append((t.name, "missing"))
                        continue
                    a, b = t.read_bytes(), old.read_bytes()
                    if a == b:
                        print(f"OK    {t.name}")
                    else:
                        drift.append((t.name, f"{len(a)}B vs {len(b)}B"))
                        print(f"DRIFT {t.name}  ({drift[-1][1]})")
                if drift:
                    print(f"\nFAIL  {len(drift)} screenshot(s) do not match the current "
                          f"source: {', '.join(n for n, _ in drift)}")
                    print("      run `python render.py` and commit the new PNGs.")
                    sys.exit(1)
                print("\nAll screenshots match the current source.")
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        finally:
            await browser.close()


asyncio.run(main())
