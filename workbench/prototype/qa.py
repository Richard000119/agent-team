#!/usr/bin/env python
"""Programmatic visual QA for the prototype renders.

Checks, per screenshot:
  1. Dimensions + palette coverage
  2. WCAG contrast for the text/background pairs actually used in styles.css
  3. Horizontal overflow (content wider than viewport -> horizontal scrollbar)
  4. Element overlap detection on the DOM (not pixels) via playwright
  5. CJK glyph sanity: tofu boxes / mojibake in the DOM text
  6. Elements whose text is clipped by their own box
"""
import asyncio
import pathlib
import re
import sys

from PIL import Image
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent
SHOTS = ROOT / "shots"

PAGES = [
    ("01-overview.html", "01-管理总览"),
    ("02-decisions.html", "02-决策中心"),
    ("03-portfolio.html", "03-项目组合"),
    ("04-execution.html", "04-执行观察"),
    ("05-records.html", "05-处理记录"),
    ("06-project.html", "06-当前项目-概览"),
    ("07-project-tasks.html", "07-当前项目-任务看板"),
    ("08-project-agents.html", "08-当前项目-Agent团队"),
]

MOJIBAKE = re.compile(r"锟斤拷|�|\?\?\?|â€")


async def main() -> None:
    problems = []
    notes = []
    # label -> {semantic class: [pages]} — filled across the whole run
    badge_index = {}

    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        for src, name in PAGES:
            path = ROOT / src
            # An unterminated HTML comment silently swallows the rest of the
            # file — the page still renders, just without its content. That
            # happened once and cost an entire section, so it is checked here
            # before anything else looks at the DOM.
            raw = path.read_text(encoding="utf-8")
            if raw.count("<!--") != raw.count("-->"):
                problems.append(
                    f"[{name}] HTML 注释未闭合: {raw.count('<!--')} 个 <!-- vs "
                    f"{raw.count('-->')} 个 -->，其后内容会被静默吞掉")
            if "</html>" not in raw.lower():
                problems.append(f"[{name}] 缺少 </html>，文件可能被截断")

            page = await browser.new_page(viewport={"width": 1687, "height": 1149})
            await page.goto(path.as_uri())
            await page.wait_for_timeout(250)

            # badge semantic classes for this page
            badges = await page.evaluate("""() => {
                const out = [];
                for (const b of document.querySelectorAll('.badge')) {
                    const t = (b.innerText || '').trim();
                    if (!t) continue;
                    const cls = [...b.classList].filter(c => c !== 'badge');
                    out.push({text: t, cls: cls.join(' ')});
                }
                return out;
            }""")
            for b in badges:
                entry = badge_index.setdefault(b["text"], {})
                entry.setdefault(b["cls"], [])
                if name not in entry[b["cls"]]:
                    entry[b["cls"]].append(name)

            # --- DOM checks ---
            body = await page.evaluate("""() => {
                const res = {
                    scrollW: document.documentElement.scrollWidth,
                    clientW: document.documentElement.clientWidth,
                    text: document.body.innerText,
                    clipped: [],
                    tinyText: [],
                    overflowX: [],
                    lowContrast: [],
                    invisible: [],
                };
                const vw = document.documentElement.clientWidth;
                // WCAG relative luminance, computed in the page
                const lum = (hex) => {
                    const m = hex.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
                    if (!m) return null;
                    const f = (c) => { c /= 255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
                    return 0.2126*f(+m[1]) + 0.7152*f(+m[2]) + 0.0722*f(+m[3]);
                };
                const ratio = (a, b) => { const l1=lum(a), l2=lum(b); if (l1===null||l2===null) return null;
                    const hi=Math.max(l1,l2), lo=Math.min(l1,l2); return (hi+0.05)/(lo+0.05); };
                // walk up for the nearest non-transparent background
                const bgOf = (el) => {
                    let n = el;
                    while (n && n !== document.documentElement) {
                        const c = getComputedStyle(n).backgroundColor;
                        if (c && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(c)) return c;
                        n = n.parentElement;
                    }
                    return 'rgb(255, 255, 255)';
                };
                const bgOfSel = (el) => {
                    // for the arrow, the relevant background is the track it sits on
                    const p = el.parentElement;
                    return p ? bgOf(p) : bgOf(el);
                };
                for (const el of document.querySelectorAll('.phase-arrow, .hint, .note, .cnt, .tab, .link, summary, .btn, .badge')) {
                    const cs = getComputedStyle(el);
                    const bg = el.classList.contains('phase-arrow') ? bgOfSel(el) : bgOf(el);
                    const r = ratio(cs.color, bg);
                    if (r === null) continue;
                    const fs = parseFloat(cs.fontSize);
                    const large = (fs >= 18) || (fs >= 14 && parseInt(cs.fontWeight,10) >= 700);
                    const need = large ? 3.0 : 4.5;
                    if (r < need) {
                        res.lowContrast.push({cls: el.className, tag: el.tagName, fs,
                                             fg: cs.color, bg, r: +r.toFixed(2), need,
                                             txt: (el.innerText||'').slice(0,26)});
                    }
                }
                // a control that renders its label in near-white on a near-white fill
                for (const b of document.querySelectorAll('button, .btn')) {
                    const cs = getComputedStyle(b);
                    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                    if (!b.innerText || !b.innerText.trim()) continue;
                    const r = ratio(cs.color, bgOf(b));
                    if (r !== null && r < 2.5) {
                        res.invisible.push({cls: b.className, fg: cs.color, bg: bgOf(b),
                                           r: +r.toFixed(2), txt: b.innerText.trim().slice(0,30),
                                           disabled: b.disabled});
                    }
                }
                for (const el of document.querySelectorAll('*')) {
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    // text clipped by its own box (has visible text but overflow hidden)
                    const cs = getComputedStyle(el);
                    const hasText = el.children.length === 0 && el.innerText && el.innerText.trim();
                    if (hasText && cs.overflow !== 'visible' && cs.textOverflow === 'ellipsis') {
                        if (el.scrollWidth > el.clientWidth + 2) {
                            res.clipped.push({tag: el.tagName, cls: el.className,
                                              txt: el.innerText.slice(0, 40),
                                              sw: el.scrollWidth, cw: el.clientWidth});
                        }
                    }
                    // font size below 10px
                    const fs = parseFloat(cs.fontSize);
                    if (hasText && fs < 10) {
                        res.tinyText.push({cls: el.className, fs: fs, txt: el.innerText.slice(0,30)});
                    }
                    // horizontal overflow beyond viewport
                    if (r.right > vw + 2 && cs.position !== 'fixed') {
                        res.overflowX.push({tag: el.tagName, cls: String(el.className).slice(0,40),
                                           right: Math.round(r.right)});
                    }
                }
                return res;
            }""")

            if body["scrollW"] > body["clientW"] + 2:
                problems.append(
                    f"[{name}] 横向溢出: scrollWidth={body['scrollW']} > clientWidth={body['clientW']}")
            if MOJIBAKE.search(body["text"]):
                problems.append(f"[{name}] 疑似乱码: {MOJIBAKE.findall(body['text'])[:5]}")
            if body["tinyText"]:
                problems.append(f"[{name}] 过小字号(<10px): {body['tinyText'][:5]}")
            for c in body["clipped"][:8]:
                notes.append(f"[{name}] 省略号截断: {c['cls']} '{c['txt']}' ({c['sw']}>{c['cw']})")
            for o in body["overflowX"][:8]:
                problems.append(f"[{name}] 元素越界: {o['tag']}.{o['cls']} right={o['right']}")
            for lc in body["lowContrast"][:10]:
                problems.append(
                    f"[{name}] 对比度不足: .{lc['cls']} {lc['fg']} on {lc['bg']} = {lc['r']}:1 "
                    f"(需 {lc['need']}:1, {lc['fs']}px) '{lc['txt']}'")
            for iv in body["invisible"][:6]:
                problems.append(
                    f"[{name}] 标签不可读: .{iv['cls']} {iv['fg']} on {iv['bg']} = {iv['r']}:1 "
                    f"'{iv['txt']}'{' (disabled)' if iv['disabled'] else ''}")

            # --- overlap check among sibling cards in grids ---
            overlaps = await page.evaluate("""() => {
                const out = [];
                const groups = ['.prio-item', '.dec-row', '.card', '.member', '.kcard', '.record',
                                '.stat', '.kpi', '.health', '.trio-step', '.proj-btn'];
                for (const sel of groups) {
                    const els = [...document.querySelectorAll(sel)];
                    for (let i = 0; i < els.length; i++) {
                        for (let j = i + 1; j < els.length; j++) {
                            const a = els[i].getBoundingClientRect();
                            const b = els[j].getBoundingClientRect();
                            if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
                            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                            if (ox > 4 && oy > 4) {
                                out.push({sel, i, j, ox: Math.round(ox), oy: Math.round(oy)});
                            }
                        }
                    }
                }
                return out;
            }""")
            for o in overlaps[:10]:
                problems.append(f"[{name}] 元素重叠: {o['sel']} #{o['i']}×#{o['j']} ({o['ox']}×{o['oy']}px)")

            await page.close()

        await browser.close()

    # --- semantic colour consistency -------------------------------------
    # A label that is a STATUS (i.e. rendered as a pill, not a `.chip`) must
    # wear the same semantic class on every page. `.chip` labels are
    # structural (role names, counts) and are exempt by design.
    semantic_badges = []
    for label, classes in badge_index.items():
        status_classes = {c: pages for c, pages in classes.items()
                          if "chip" not in c and c.strip()}
        if len(status_classes) > 1:
            semantic_badges.append({
                "label": label,
                "classes": {c: ",".join(p) for c, p in status_classes.items()},
            })
    if semantic_badges:
        for sc in semantic_badges:
            problems.append(
                f"[语义色] 「{sc['label']}」在不同页面用了不同语义色: "
                + ", ".join(f"{k}@{v}" for k, v in sorted(sc["classes"].items())))

    # --- contrast checks on the palette actually used ---
    # The tokens are read from the live stylesheet, so a token change can never
    # silently drift away from this table.
    def lum(hexstr):
        r, g, b = (int(hexstr[i:i+2], 16) / 255 for i in (1, 3, 5))
        f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

    def ratio(a, b):
        l1, l2 = lum(a), lum(b)
        hi, lo = max(l1, l2), min(l1, l2)
        return (hi + 0.05) / (lo + 0.05)

    def read_tokens():
        css = (ROOT / "styles.css").read_text(encoding="utf-8")
        out = {}
        for name in ("--atw-text", "--atw-muted", "--atw-subtle", "--atw-bg", "--atw-base",
                     "--atw-card", "--atw-sunken", "--atw-accent", "--atw-accent-ink",
                     "--atw-accent-wash", "--atw-on-accent", "--atw-line", "--atw-line-strong"):
            m = re.search(re.escape(name) + r":\s*(#[0-9A-Fa-f]{6})", css)
            if m:
                out[name] = m.group(1).upper()
        return out

    T = read_tokens()
    missing = [n for n in ("--atw-text", "--atw-muted", "--atw-subtle", "--atw-accent",
                           "--atw-card", "--atw-sunken", "--atw-on-accent") if n not in T]
    if missing:
        problems.append(f"[令牌] styles.css 缺少: {', '.join(missing)}")

    def t(name, fallback):
        return T.get(name, fallback)

    pairs = [
        ("主文本 / 卡片", t("--atw-text", "#0F1115"), t("--atw-card", "#FFFFFF")),
        ("次文本 / 卡片", t("--atw-muted", "#61666B"), t("--atw-card", "#FFFFFF")),
        ("主文本 / 底色", t("--atw-text", "#0F1115"), t("--atw-base", "#F3F6F8")),
        ("次文本 / 底色", t("--atw-muted", "#61666B"), t("--atw-base", "#F3F6F8")),
        ("次文本 / 凹陷面", t("--atw-muted", "#61666B"), t("--atw-sunken", "#F7F9FA")),
        # tertiary text is used at 11px, so it must clear 4.5:1, not 3:1
        ("三级文本 / 卡片", t("--atw-subtle", "#6B7279"), t("--atw-card", "#FFFFFF")),
        ("三级文本 / 凹陷面", t("--atw-subtle", "#6B7279"), t("--atw-sunken", "#F7F9FA")),
        # accent is used for link text on white AND as a button fill
        ("主色链接 / 卡片", t("--atw-accent", "#3A6DD8"), t("--atw-card", "#FFFFFF")),
        ("主色链接 / 凹陷面", t("--atw-accent", "#3A6DD8"), t("--atw-sunken", "#F7F9FA")),
        ("白字 / 主色按钮", t("--atw-on-accent", "#FFFFFF"), t("--atw-accent", "#3A6DD8")),
        ("主色文字 / 主色浅底", t("--atw-accent-ink", "#2C5BC4"), t("--atw-accent-wash", "#EEF3FD")),
        ("成功 / 成功底", "#0B6B3A", "#E5F6EC"),
        ("警告 / 警告底", "#7A4A00", "#FDF1DC"),
        ("失败 / 失败底", "#9C1C1C", "#FDEAEA"),
        ("信息 / 信息底", "#14506E", "#E6F1F9"),
        ("P0 / P0 底", "#B4231F", "#FDECEA"),
        ("P1 / P1 底", "#9A5B00", "#FEF3E0"),
        ("次文本 / 白底(表格头)", t("--atw-muted", "#61666B"), t("--atw-sunken", "#F7F9FA")),
        # disabled controls must stay readable too
        ("禁用文字 / 禁用底", t("--atw-muted", "#61666B"), "#E9ECEF"),
    ]
    contrast_lines = []
    for label, fg, bg in pairs:
        r = ratio(fg, bg)
        grade = "AAA" if r >= 7 else "AA" if r >= 4.5 else "AA-large" if r >= 3 else "FAIL"
        contrast_lines.append(f"  {label:24s} {fg} on {bg}  {r:5.2f}:1  {grade}")
        if grade == "FAIL":
            problems.append(f"[对比度] {label} 仅 {r:.2f}:1 (FAIL)")
        # tertiary text and accent links are small text — they need full AA
        if label.startswith(("三级", "主色链接")) and r < 4.5:
            problems.append(f"[对比度] {label} 仅 {r:.2f}:1，小字需 ≥4.5:1")

    # --- palette of rendered shots ---
    print("=" * 72)
    print("渲染图尺寸与配色")
    print("=" * 72)
    for src, name in PAGES:
        f = SHOTS / f"{name}.png"
        if not f.exists():
            problems.append(f"[{name}] 缺少渲染图")
            continue
        im = Image.open(f).convert("RGB")
        cols = im.getcolors(maxcolors=1 << 24) or []
        cols.sort(reverse=True)
        total = sum(c for c, _ in cols)
        top = ", ".join(f"#{r:02X}{g:02X}{b:02X} {c*100/total:.1f}%" for c, (r, g, b) in cols[:5])
        print(f"  {name:26s} {im.width}x{im.height}  {top}")
        if im.width < 3000:
            notes.append(f"[{name}] 渲染宽度 {im.width} (<3000, 2x DPR 下约 {im.width//2} CSS px)")

    print()
    print("=" * 72)
    print("对比度检查 (WCAG)")
    print("=" * 72)
    print("\n".join(contrast_lines))

    print()
    print("=" * 72)
    print(f"问题 ({len(problems)})")
    print("=" * 72)
    for p in problems:
        print("  ✗ " + p)
    if not problems:
        print("  无")

    print()
    print("=" * 72)
    print(f"提示 ({len(notes)})")
    print("=" * 72)
    for n in notes:
        print("  · " + n)
    if not notes:
        print("  无")


asyncio.run(main())
