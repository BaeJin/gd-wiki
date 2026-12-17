"""Synthetic Drive only. Run against a local or staged public directory."""
import os
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright
import editor_smoke as mock

if os.getenv('GD_TEST_PUBLIC'):
    mock.public = Path(os.environ['GD_TEST_PUBLIC'])
mock.signed_in = True
mock.bodies['note'] = '# Home\n\n[go across](https://drive.google.com/open?id=otherdoc)'
dest = dict(mock.doc('otherdoc', 'Test.md'), driveId='other', parents=['other'])
target_reads = []
status = 200
excluded = False
prefs = ['work']
conflict = False

def serve(route):
    request = route.request
    u = urlsplit(request.url)
    q = parse_qs(u.query)
    if u.hostname == 'www.googleapis.com' and u.path.endswith('/files/prefs') and request.method!='OPTIONS':
        headers = {'Access-Control-Allow-Origin':mock.origin}
        if request.method=='PUT':
            assert request.headers['if-match']=='"pref"'
            if conflict:return route.fulfill(json={},status=412,headers=headers)
            prefs[:]=request.post_data_json['driveIds']
            return route.fulfill(json={'id':'prefs'},headers=headers)
        if 'alt' in q:return route.fulfill(json={'format':1,'driveIds':prefs},headers=headers)
        return route.fulfill(json={'version':'1','etag':'"pref"'},headers=headers)
    if u.hostname == 'www.googleapis.com' and request.method == 'GET':
        headers = {'Access-Control-Allow-Origin':mock.origin}
        if u.path.endswith('/drives'):
            return route.fulfill(json={'drives':[dict(id='work',name='A'),dict(id='other',name='B')]},headers=headers)
        if u.path.endswith('/otherdoc'):
            if 'alt' in q:
                target_reads.append('body')
                return route.fulfill(body='# Destination',headers=headers)
            assert 'driveId' in q['fields'][0]
            return route.fulfill(json=dest if status==200 else {},status=status,headers=headers)
        if q.get('driveId')==['other']:
            if u.path.endswith('/files'):
                return route.fulfill(json={'files':[] if excluded else [dest]},headers=headers)
            if u.path.endswith('/changes'):
                return route.fulfill(json={'changes':[],'newStartPageToken':'3'},headers=headers)
    return mock.serve(route)

with sync_playwright() as pw:
    browser=pw.chromium.launch()
    page=browser.new_page(viewport={'width':390,'height':780})
    page.set_default_timeout(10000)
    page.on('pageerror',lambda e:mock.errors.append(str(e)))
    page.route('**/*',serve)
    page.goto(mock.origin+'/?project=work&doc=note')
    find=page.locator
    link=find('#preview a').filter(has_text='go across')
    link.click()
    find('#crossGo').wait_for()
    assert 'A' in find('#crossRoute').inner_text() and 'B' in find('#crossRoute').inner_text()
    assert page.evaluate('document.querySelector("#crossDrive").scrollWidth <= document.querySelector("#crossDrive").clientWidth')
    find('#crossCancel').click()
    assert not target_reads and 'doc=note' in page.url
    link.click()
    find('#crossGo').wait_for()
    excluded=True
    find('#crossAdd').click()
    find('#crossStatus').filter(has_text='권한').wait_for()
    assert not target_reads and 'doc=note' in page.url
    find('#crossCancel').click()
    excluded=False
    status=403
    link.click()
    page.get_by_text('권한',exact=False).filter(visible=True).first.wait_for()
    page.keyboard.press('Escape')
    assert not target_reads
    status=200
    link.click()
    find('#crossGo').click()
    find('#preview').filter(has_text='Destination').wait_for()
    assert 'project=other&doc=otherdoc' in page.url
    page.go_back()
    link.wait_for()
    assert 'project=work&doc=note' in page.url and not mock.errors and not mock.writes
    assert prefs==['work']
    link.click()
    conflict=True
    find('#crossAdd').click()
    find('#crossStatus').filter(has_text='저장하지 못했습니다').wait_for()
    assert prefs==['work'] and 'doc=note' in page.url
    conflict=False
    find('#crossAdd').click()
    find('#preview').filter(has_text='Destination').wait_for()
    assert prefs==['work','other'] and not mock.errors
    page.reload()
    find('#preview').filter(has_text='Destination').wait_for()
    assert not find('#crossDrive').is_visible()
    browser.close()
    print('OK: cancel, scope, permission, open by ID, back, temporary visit, save conflict, add and reload')
