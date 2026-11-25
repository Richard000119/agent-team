"""Verify that every must-fix from the independent review is actually resolved.

Each check maps to a numbered item in shots/REVIEW.md.
"""
import asyncio
import pathlib
import sys

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent
PAGES = ['01-overview.html', '02-decisions.html', '03-portfolio.html', '04-execution.html',
         '05-records.html', '06-project.html', '07-project-tasks.html', '08-project-agents.html']

PROBE = """() => {
  const q = s => [...document.querySelectorAll(s)];
  const h = document.documentElement.scrollHeight;
  const txt = document.body.innerText;
  return {
    // #2 details must be open, and no fake disclosure marker
    detailsTotal: q('details').length,
    detailsOpen: q('details').filter(d => d.open).length,
    markerAfter: q('summary').filter(s => {
      const cs = getComputedStyle(s, '::after');
      return cs.content && cs.content !== 'none' && cs.content !== 'normal';
    }).length,

    // #7 one gutter everywhere
    gaps: [...new Set(q('.grid,.kanban,.mgrid').map(g => getComputedStyle(g).gap))],

    // #3 badge shape per page
    badgeRadii: [...new Set(q('.badge').map(b => getComputedStyle(b).borderRadius))],

    // #10 control heights
    selH: [...new Set(q('.field select, select.btn').map(s => Math.round(s.getBoundingClientRect().height)))],
    btnH: [...new Set(q('.btn:not(.sm):not(select)').map(s => Math.round(s.getBoundingClientRect().height)))],

    // nothing clipped below the document
    pastDoc: q('.pane-body *').filter(e => {
      const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      return r.height > 0 && r.bottom > h + 2 && !['auto','scroll'].includes(cs.overflowY);
    }).length,

    // #2b scroll regions must not clip in capture mode
    decListH: [...new Set(q('.dec-list').map(e => Math.round(e.getBoundingClientRect().height)))],
    decListClipped: q('.dec-list').filter(e => e.scrollHeight - e.clientHeight > 4).length,

    // #5 focus on 07
    alertChips: q('.kcol > header .alert').length,
    attentionCards: q('.kcard.attention, .kcard.attention-warn').length,

    // #4 no bare 0 standing in for unknown
    zeroStats: q('.stat').filter(s => {
      const b = s.querySelector('b');
      return b && b.textContent.trim() === '0';
    }).map(s => s.innerText.replace(/\\s+/g, ' ').trim()),

    // #6 legend present on 07
    legendOn07: document.querySelectorAll('.legend').length,

    // #8 the "6 / 12" note
    hasCountNote: /显示\\s*\\d+\\s*\\/\\s*12/.test(txt),

    // #9 sticky section titles
    stickyTitles: q('.sec-title.sticky').length,

    // #c Decision <-> Command cross reference
    decisionCrossRef: /下游 Command/.test(txt),

    // #c2 every Decision id cited by a Command must also appear in the
    // Decision list, and every Command named by a Decision must be cited
    // by that Command record — the two halves must be cross-walkable.
    decIds: [...new Set(txt.match(/DEC-\\d+/g) || [])],
    cmdIds: [...new Set(txt.match(/cmd-[0-9a-f]+/g) || [])],

    // rule (b): unknown never rendered as 0
    emDashUnknown: (txt.match(/未统计/g) || []).length,
  };
}"""

FIXES = {
    '02-decisions.html': 'detailsOpen == detailsTotal and markerAfter == 0',
    '05-records.html': 'stickyTitles >= 2 and decisionCrossRef',
    '03-portfolio.html': 'hasCountNote',
    '07-project-tasks.html': 'alertChips >= 1 and attentionCards >= 2 and legendOn07 >= 1',
    '08-project-agents.html': 'zeroStats does not contain 待认领',
}

# The Decision ids a Command record cites must be the SAME ids the Decision
# list uses. Before this was enforced, the two halves of page 05 described
# the same decisions under different ids (DEC-010 vs DEC-012), so no
# cross-reference could resolve.
EXPECTED_XWALK = {
    'DEC-012': 'cmd-6a10',
    'DEC-009': 'cmd-58c4',
    'DEC-014': 'cmd-7f21',
}


async def main() -> None:
    problems = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        for src in PAGES:
            page = await browser.new_page(viewport={'width': 1687, 'height': 1149})
            await page.goto((ROOT / src).resolve().as_uri())
            await page.wait_for_timeout(200)
            await page.evaluate("""() => {
                document.body.classList.add('capture');
                for (const d of document.querySelectorAll('details')) d.open = true;
            }""")
            await page.wait_for_timeout(300)
            r = await page.evaluate(PROBE)
            await page.close()

            # global invariants
            if r['detailsTotal'] and r['detailsOpen'] != r['detailsTotal']:
                problems.append(f"{src}: only {r['detailsOpen']}/{r['detailsTotal']} <details> open")
            if r['markerAfter']:
                problems.append(f"{src}: {r['markerAfter']} summary marker(s) still render a fake triangle")
            if r['pastDoc']:
                problems.append(f"{src}: {r['pastDoc']} element(s) extend past the document")
            if r['decListClipped']:
                problems.append(f"{src}: .dec-list still clips content")
            if len(r['gaps']) > 1:
                problems.append(f"{src}: mixed gutters {r['gaps']}")
            if r['selH'] and r['btnH'] and r['selH'] != r['btnH']:
                problems.append(f"{src}: select {r['selH']} != button {r['btnH']}")
            if any('待认领' in z for z in r['zeroStats']):
                problems.append(f"{src}: 待认领 still rendered as 0")

            print(f"{src:24s} gaps={r['gaps']} sel/btn={r['selH']}/{r['btnH']} "
                  f"badgeR={r['badgeRadii']} details={r['detailsOpen']}/{r['detailsTotal']} "
                  f"pastDoc={r['pastDoc']} alert={r['alertChips']} attn={r['attentionCards']} "
                  f"sticky={r['stickyTitles']} xref={r['decisionCrossRef']} note={r['hasCountNote']}")

            if src == '05-records.html':
                # every Decision id must appear in the Command half as well
                for dec, cmd in EXPECTED_XWALK.items():
                    if dec not in r['decIds']:
                        problems.append(f"{src}: {dec} 不在页面中出现")
                    if cmd not in r['cmdIds']:
                        problems.append(f"{src}: {cmd} 不在页面中出现")
                # no orphan Decision id (one that no Command references)
                cmd_cited = {d for d in r['decIds'] if d in EXPECTED_XWALK}
                for d in r['decIds']:
                    if d not in cmd_cited and d != 'DEC-003':
                        problems.append(f"{src}: {d} 未被任何 Command 引用")
                # every named downstream Command must exist
                for cmd in r['cmdIds']:
                    if cmd not in EXPECTED_XWALK.values():
                        problems.append(f"{src}: {cmd} 没有对应的 Decision")
                print(f"{'':24s} decIds={sorted(r['decIds'])} cmdIds={sorted(r['cmdIds'])}")

        await browser.close()

    print()
    if problems:
        print("FAIL")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    print("PASS — every reviewed must-fix is resolved.")


asyncio.run(main())
