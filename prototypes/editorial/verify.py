"""Run with Python Playwright and a local Chrome install; the prototype needs neither."""
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
TITLES = ['给口播剪掉重复句', '我怎样整理七个平台的封面', '把一篇长文改成三条短片']


def verify(browser, width, height):
    context = browser.new_context(offline=True, viewport={'width': width, 'height': height})
    page = context.new_page()
    requests, errors = [], []
    page.on('request', lambda r: requests.append(r.url))
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto((ROOT / 'index.html').as_uri())
    loc = page.locator

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.title()

    fits()
    assert loc('h1').inner_text() == TITLES[0]
    page.keyboard.press('Tab')
    assert loc('.skip').evaluate('el => el === document.activeElement')
    loc('#works').click()
    assert loc('#work-list').is_hidden()
    loc('#works').click()
    loc('.art-link').click()
    assert loc('.proof-board').is_visible()
    intros, covers, copies = set(), set(), set()
    for i, title in enumerate(TITLES):
        loc(f'[data-work="{i}"]').click()
        assert loc('h1').inner_text() == title
        loc('.tabs [data-tab="0"]').click()
        intros.add(loc('.lead').inner_text())
        loc('#focus').click()
        assert loc('.rail').is_hidden() and loc('.sidebar').is_hidden()
        page.keyboard.press('Escape')
        assert loc('.sidebar').is_visible()
        fits()
        loc('.tabs [data-tab="1"]').click()
        covers.add(loc('.art-title').inner_text())
        box = loc('.cover-art').bounding_box()
        assert abs(box['width'] / box['height'] - 0.75) < 0.005
        fits()
        loc('.tabs [data-tab="2"]').click()
        for platform in range(3):
            loc(f'[data-platform="{platform}"]').click()
            copies.add(loc('.copy-sheet h3').inner_text())
            fits()
    assert (len(intros), len(covers), len(copies)) == (3, 3, 9)
    loc('#overview').click()
    assert loc('tbody tr').count() == 7
    changes = set()
    for day in (7, 15, 30):
        loc(f'[data-days="{day}"]').click()
        assert f'近 {day} 天净增' in loc('thead').inner_text()
        for column in (2, 3):
            values = loc(f'tbody td:nth-child({column})').all_inner_texts()
            total = int(loc('.stats strong').nth(column - 2).inner_text().replace(',', ''))
            assert total == sum(int(v.replace(',', '')) for v in values)
            if column == 3:
                changes.add(total)
        fits()
    assert len(changes) == 3
    loc('#works').click()
    assert loc('h1').inner_text() == TITLES[-1]
    assert not errors, errors
    assert {urlparse(url).scheme for url in requests} == {'file'}, requests
    assert {Path(urlparse(url).path).name for url in requests} == {'index.html', 'desk.css', 'desk.js'}
    print(f'PASS {width}×{height}: offline, navigation, 3 scripts/covers, 9 platform copies, focus, 7/15/30 totals, no horizontal overflow or JS errors')
    context.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome', headless=True,
                                         executable_path=os.environ.get('CHROME_BIN'))
    try:
        for size in [(1440, 900), (1024, 768), (820, 1180), (768, 1024), (390, 844), (320, 700)]:
            verify(browser, *size)
    finally:
        browser.close()
