"""Exercise only local assets with synthetic Drive responses and no .index."""
import os
import editor_smoke as mock
from playwright.sync_api import sync_playwright

old = 'https://drive.google.com/open?id=gone'
link = '[주간 보고서]('+old+')'
prefix = '---\r\nref: "'+link+'"\r\n---\r\n# 팀 회의록\r\n\r\n'+link+' \x60'+link+'\x60\r\n\r\n'
suffix = '\r\n\r\n[권한 제한](https://drive.google.com/open?id=restricted)\r\n\r\n[[없는 문서|별칭]]'
mock.bodies['note']=prefix+link+suffix
mock.rows['read']['name']='주간 보고서.md'
mock.bodies['read']='# 보고서\n\n'+link
mock.signed_in=True
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    page=browser.new_page(viewport={'width':1200,'height':820})
    page.set_default_timeout(5000)
    page.on('pageerror',lambda e:mock.errors.append(str(e)))
    page.route('**/*',mock.serve)
    page.goto(mock.origin)
    find=page.locator
    broken=find('#preview a.repair-link')
    close=find('#repairCancel')
    apply=find('#repairApply')
    pick=find('#repairResults button').first
    def choose():
        broken.nth(1).click()
        pick.click()
        assert apply.is_enabled()
    def capture(name):
        if os.environ.get('GD_TEST_SHOTS'):
            page.screenshot(path=os.path.join(os.environ['GD_TEST_SHOTS'],name+'.png'))
    choose()
    assert not mock.writes
    capture('repair')
    find('#repairPreview').click()
    page.wait_for_function("document.querySelector('#repairSnippet').textContent.includes('보고서')")
    page.set_viewport_size({'width':390,'height':780})
    capture('repair-mobile')
    assert page.evaluate("document.querySelector('#repairDialog').scrollWidth<=document.querySelector('#repairDialog').clientWidth")
    find('#repairQuery').fill('no-match')
    assert apply.is_disabled() and not find('#repairResults button').count()
    find('#repairQuery').fill('주간')
    pick.click()
    close.click()
    broken.nth(2).click()
    page.wait_for_function("document.querySelector('#repairStatus').textContent.includes('접근 권한')")
    assert not apply.is_visible()
    close.click()
    choose()
    mock.rows['gone']=mock.doc('gone','복원된 보고서.md')
    apply.click()
    page.wait_for_function("document.querySelector('#repairNotice').textContent.includes('원래 링크 상태')")
    assert not mock.writes
    del mock.rows['gone']
    close.click()
    choose()
    mock.rows['read']['capabilities']['canDownload']=False
    apply.click()
    page.wait_for_function("document.querySelector('#repairNotice').textContent.includes('위치나 권한')")
    assert not mock.writes
    mock.rows['read']['capabilities']['canDownload']=True
    close.click()
    choose()
    mock.race=True
    apply.click()
    page.wait_for_function("document.querySelector('#repairNotice').textContent.includes('저장하지')")
    assert mock.bodies['note']==prefix+link+suffix
    close.click()
    choose()
    apply.click()
    find('#repairDialog').wait_for(state='hidden')
    assert mock.bodies['note']==prefix+link.replace('gone','read')+suffix,mock.bodies['note']
    assert mock.writes==['PUT','PUT']
    broken.last.click()
    find('#repairQuery').fill('주간')
    pick.click()
    apply.click()
    find('#repairDialog').wait_for(state='hidden')
    assert mock.bodies['note'].endswith('[별칭](https://drive.google.com/open?id=read)')
    find('#preview a:not(.repair-link)').first.click()
    page.wait_for_function("current.id==='read' && !busy")
    broken.first.click()
    find('#repairQuery').wait_for()
    assert not apply.is_visible()
    assert not mock.errors,mock.errors
    print('Passed: no index, mobile, repeated links, CRLF, YAML, code, preview, permissions, conditional writes, legacy')
    browser.close()
