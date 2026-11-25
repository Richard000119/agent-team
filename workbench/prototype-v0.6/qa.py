#!/usr/bin/env python
"""Layout / a11y / commander-structure checks for the v0.6 cockpit prototype.

Checks run against real Chromium renders, not eyeballing:
  * horizontal overflow per page
  * cockpit fits ONE screen (no pane scroll at 1687x1050)
  * no <table> and no peer functional nav outside drill-down dialogs
  * exactly one saturated primary action per decision-queue card
  * pairwise overlap of queue cards / team rows / outcome cells
  * minimum font size >= 11px
  * dialog widths match the wide-modal ruling (880 / 1080 / 640)
  * contrast of the load-bearing foreground/background pairs
"""
import asyncio
import pathlib
import sys

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent

PROBE = """() => {
  const out = {};
  const de = document.documentElement;
  out.hOverflow = de.scrollWidth > de.clientWidth;
  const pane = document.querySelector('.pane-body');
  out.paneScroll = pane ? pane.scrollHeight - pane.clientHeight : 0;
  out.tablesOutsideDialog = [...document.querySelectorAll('table')]
      .filter(t => !t.closest('dialog')).length;
  out.peerNav = document.querySelectorAll('.rail, .proj-side, .tabs').length;
  out.qPrimary = [...document.querySelectorAll('.qcard:not(.suggested)')]
      .map(c => c.querySelectorAll('.btn.primary').length);
  const rects = sel => [...document.querySelectorAll(sel)]
      .map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
  const overlap = sel => {
    const r = rects(sel); let n = 0;
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const a = r[i], b = r[j];
      if (a.left < b.right - 1 && b.left < a.right - 1 &&
          a.top < b.bottom - 1 && b.top < a.bottom - 1) n++;
    }
    return n;
  };
  out.overlap = overlap('.qcard') + overlap('.teamrow') + overlap('.outcome');
  out.minFont = Math.min(...[...document.querySelectorAll('body *')]
      .filter(e => e.innerText && e.innerText.trim() && e.children.length === 0)
      .map(e => parseFloat(getComputedStyle(e).fontSize)));
  out.dialogs = [...document.querySelectorAll('dialog.modal')].map(d => {
    d.showModal();
    const w = Math.round(d.getBoundingClientRect().width);
    d.close();
    return [d.id, w];
  });
  return out;
}"""

# (foreground, background) pairs that carry meaning in the cockpit
PAIRS = [
    ("#FFFFFF", "#3A6DD8"),  # primary button label
    ("#0F1115", "#FFFFFF"),  # body text
    ("#61666B", "#FFFFFF"),  # muted text
    ("#6B7279", "#FFFFFF"),  # subtle 11px text
    ("#B4231F", "#FDECEA"),  # P0
    ("#9A5B00", "#FEF3E0"),  # P1
    ("#14506E", "#E6F1F9"),  # P2 / info
    ("#9C1C1C", "#FDEAEA"),  # err
    ("#0B6B3A", "#E5F6EC"),  # ok
    ("#45525C", "#EEF1F4"),  # neutral
    ("#1F3D6B", "#EEF3FD"),  # note / accent wash text
]


def lum(hexstr):
    hexstr = hexstr.lstrip("#")
    chans = []
    for i in (0, 2, 4):
        c = int(hexstr[i:i + 2], 16) / 255
        chans.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    r, g, b = chans
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(fg, bg):
    a, b = lum(fg), lum(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


async def main():
    fails = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        for src in ("index.html", "archive.html"):
            page = await browser.new_page(viewport={"width": 1687, "height": 1050})
            await page.goto((ROOT / src).as_uri())
            r = await page.evaluate(PROBE)
            tag = src
            if r["hOverflow"]:
                fails.append(f"{tag}: horizontal overflow")
            if src == "index.html":
                if r["paneScroll"] > 0:
                    fails.append(f"{tag}: cockpit scrolls {r['paneScroll']}px (must fit one screen)")
                if r["tablesOutsideDialog"]:
                    fails.append(f"{tag}: {r['tablesOutsideDialog']} table(s) outside dialogs")
                if r["peerNav"]:
                    fails.append(f"{tag}: peer functional nav present ({r['peerNav']})")
                if any(n != 1 for n in r["qPrimary"]):
                    fails.append(f"{tag}: queue card primary-action counts {r['qPrimary']}")
            if r["overlap"]:
                fails.append(f"{tag}: {r['overlap']} overlapping blocks")
            if r["minFont"] < 11:
                fails.append(f"{tag}: font below 11px ({r['minFont']})")
            if src == "index.html":
                want = {"m-tasks": 1080, "m-exec": 880, "m-chain": 880,
                        "m-portfolio": 880, "m-submit": 640, "m-dispatch": 640}
                for did, w in r["dialogs"]:
                    if want.get(did) != w:
                        fails.append(f"{tag}: dialog {did} width {w} != {want.get(did)}")
            print(f"PROBE {tag}: paneScroll={r['paneScroll']} overlap={r['overlap']} "
                  f"minFont={r['minFont']} tablesOutside={r['tablesOutsideDialog']} "
                  f"peerNav={r['peerNav']} qPrimary={r['qPrimary']}")
            await page.close()
        await browser.close()

    for fg, bg in PAIRS:
        cr = ratio(fg, bg)
        level = "AA" if cr >= 4.5 else ("AA-large" if cr >= 3 else "FAIL")
        print(f"CONTRAST {fg} on {bg}: {cr:.2f} {level}")
        if cr < 3:
            fails.append(f"contrast {fg}/{bg} = {cr:.2f}")

    if fails:
        print("\nFAIL")
        for f in fails:
            print("  -", f)
        sys.exit(1)
    print("\nAll cockpit checks pass.")


asyncio.run(main())