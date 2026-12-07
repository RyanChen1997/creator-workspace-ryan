"""Offline interaction smoke test; run with Python Playwright and headless Chromium installed."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
works = ['给口播剪掉重复句', '我怎样整理七个平台的封面', '把一篇长文改成三条短片']
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    ctx = browser.new_context(offline=True, reduced_motion='reduce')
    page = ctx.new_page()
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: requests.append(req.url))
    for w,h in [(1440,900),(1024,768),(820,1180),(768,1024),(390,844),(320,740)]:
        page.set_viewport_size({'width':w,'height':h})
        page.goto((root/'index.html').as_uri())
        assert page.title()=='监看台 · 总览'
        assert page.locator('tbody tr').count()==7
        values = page.locator('tbody tr').evaluate_all("rows=>rows.map(r=>Array.from(r.cells).slice(1,5).map(c=>Number(c.textContent.replaceAll(',','').replace('−','-'))))")
        total = [sum(col) for col in zip(*values)]
        assert total[0]==128640 and page.locator('.bigread').inner_text()=='128,640人'
        assert all(f'+{n:,}'==s for n,s in zip(total[1:],page.locator('.gain strong').all_text_contents()))
        if w in (1440,390):
            dest=root/'.taste-skill';dest.mkdir(exist_ok=True)
            page.screenshot(path=str(dest/f'overview-{w}.png'),full_page=True)
        for d in (7,15,30):
            page.locator(f'[data-days="{d}"]').click()
            assert page.locator('.chart').get_attribute('aria-label').startswith(f'最近 {d} 天')
        assert page.locator('html').evaluate('(el)=>el.scrollWidth <= innerWidth')
        slider=page.get_by_role('slider');slider.focus();slider.press('ArrowLeft')
        assert slider.input_value()=='29' and '06/29' in slider.get_attribute('aria-valuetext')
        assert page.locator('.tablewrap').evaluate('el=>el.scrollWidth<=el.clientWidth')
        if w<=830:page.locator('.menu').click()
        page.locator('#works').click();assert page.locator('#programs').is_hidden()
        page.locator('#works').click();assert page.locator('#programs').is_visible()
        for i,title in enumerate(works):
            if w<=830 and i:page.locator('.menu').click()
            page.locator(f'[data-work="{i}"]').click()
            assert page.locator('h1').inner_text()==title
            assert page.locator('article').count()==3
            page.locator('[data-tab="1"]').click()
            assert page.locator('.coverstage img').evaluate('el=>el.complete && el.naturalWidth>0')
            assert page.locator('.coverstage img').get_attribute('src')==f'covers/0{i+1}.svg'
            page.locator('[data-tab="2"]').click()
            old=page.locator('dd').first.inner_text();page.locator('[data-platform="1"]').click()
            assert old!=page.locator('dd').first.inner_text()
            assert page.locator('html').evaluate('(el)=>el.scrollWidth <= innerWidth')
            page.locator('[data-tab="0"]').click()
        if w<=830:page.locator('.menu').click()
        page.locator('#overview').click();assert page.locator('h1').inner_text()=='粉丝总览'
        print(w,h,'PASS')
    assert not errors,errors
    assert all(url.startswith(('file:','data:')) for url in requests),requests
    print('PASS: file:// only, no uncaught JS errors, all screenshots and interactions checked.')
    browser.close()
