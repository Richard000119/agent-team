#!/usr/bin/env python
"""Interaction smoke test for the v0.6 cockpit prototype (real Chromium).

Asserts the commander loop is clickable, not just painted:
  queue primary action opens the decision chain; management zone defaults
  collapsed; the confirmation gate enables the side-effect button; backdrop
  and close button dismiss; mission bar and team rows open their drill-downs.
"""
import asyncio
import pathlib

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        p = await b.new_page(viewport={"width": 1687, "height": 1050})
        await p.goto((ROOT / "index.html").as_uri())
        await p.click(".qcard .btn.primary")
        assert await p.evaluate("document.getElementById('m-chain').open"), "chain modal did not open on click"
        assert await p.evaluate("document.getElementById('confirm').disabled"), "confirm should start disabled"
        assert await p.evaluate("!document.querySelector('#m-chain details').open"), "management zone must default collapsed"
        await p.click("#m-chain details summary")
        await p.check("#gate")
        assert await p.evaluate("!document.getElementById('confirm').disabled"), "gate did not enable confirm"
        await p.mouse.click(30, 600)
        assert await p.evaluate("!document.getElementById('m-chain').open"), "backdrop click did not close"
        await p.click('.missionbar [data-open="m-tasks"]')
        assert await p.evaluate("document.getElementById('m-tasks').open"), "kanban did not open"
        await p.click("#m-tasks [data-close]")
        assert await p.evaluate("!document.getElementById('m-tasks').open"), "close button failed"
        await p.click(".teamrow.blocked")
        assert await p.evaluate("document.getElementById('m-exec').open"), "team row did not open exec"
        print("INTERACTION OK: click-open / default-collapsed / gate / backdrop-close / close-btn / team-row")
        await b.close()


asyncio.run(main())