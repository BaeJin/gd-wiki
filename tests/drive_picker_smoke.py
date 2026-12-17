"""Exercise personal drive selection without real OAuth or Drive access."""
import json
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright
import editor_smoke as mock

mock.signed_in = True
mock.rows['note']['driveId']='work'
ids, revision, fail = [], 0, False
calls, errors = [], []
def serve(route):
    global ids, revision
    r=route.request
    url=urlsplit(r.url)
    if url.hostname!='www.googleapis.com' or r.method=='OPTIONS':
        return mock.serve(route)
    q=parse_qs(url.query)
    def send(data,status=200):
        route.fulfill(json=data,status=status,headers={'Access-Control-Allow-Origin':mock.origin})
    if url.path.endswith('/drives'):
        return send(dict(drives=[dict(id='work',name='팀 홈'),dict(id='other',name='운영 자료')]))
    if q.get('spaces')==['appDataFolder']:
        assert 'gd-wiki-drives.json' in q['q'][0]
        return send(dict(files=[dict(id='prefs',version=str(revision))] if revision else []))
    if url.path.endswith('/files/prefs') and r.method=='GET':
        if 'alt' in q:return send(dict(format=1,driveIds=ids))
        return send(dict(version=str(revision),etag='"rev"'))
    if r.method!='GET':
        if r.method=='POST':
            assert not revision and url.path=='/upload/drive/v3/files'
            chunks=r.post_data.split('\r\n\r\n')
            assert json.loads(chunks[1].split('\r\n')[0])['parents']==['appDataFolder']
            data=json.loads(chunks[2].split('\r\n')[0])
        else:
            assert r.method=='PUT' and url.path=='/upload/drive/v2/files/prefs'
            assert r.headers['if-match']=='"rev"'
            if fail:return send({},412)
            data=r.post_data_json
        assert set(data)=={'format','driveIds'} and data['format']==1
        ids=data['driveIds']
        revision+=1
        return send(dict(id='prefs'))
    calls.append(url.path)
    return mock.serve(route)

with sync_playwright() as pw:
    b=pw.chromium.launch()
    p=b.new_page(viewport={'width':1280,'height':800})
    p.set_default_timeout(5000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',serve)
    click=lambda key:p.locator('#'+key).click()
    ready=lambda:p.wait_for_function("()=>current?.id==='note' && !busy && !syncing")
    p.goto(mock.origin)
    p.wait_for_selector('#welcomeAdd')
    assert not calls and not p.is_visible('.shell')
    assert p.locator('a[href*=viewform]').count()==0




    for width in [320,375,740,768,1024,1280]:
        p.set_viewport_size(dict(width=width,height=780))

        assert p.evaluate('''() => {
            const rect=id=>document.getElementById(id).getBoundingClientRect();
            return rect("projects").right<=rect(innerWidth>740?"account":"logout").left &&
                rect("logout").right<=innerWidth;
        }'''),width
    click('welcomeAdd')
    p.fill('#projectSearch','팀')
    assert p.locator('#projectOptions button').count()==1
    click('projectOptions button')
    click('closeProjects')
    assert not ids and not calls and not revision
    p.goto(mock.origin+'/?project=work&doc=note')
    click('crossCancel')
    click('welcomeAdd')
    assert not calls and not ids
    click('crossGo')
    ready()
    assert not ids and not revision
    p.reload()
    click('crossAdd')
    ready()
    assert ids==['work']
    p.goto(mock.origin)
    ready()
    click('projects')
    assert p.locator('#projectOptions button').count()==1
    click('addDrive')
    assert '운영 자료' in p.inner_text('#projectOptions') and '팀 홈' not in p.inner_text('#projectOptions')
    click('backDrives')
    click('manageDrives')
    click('projectOptions button')
    fail=True
    click('saveChoice')
    p.wait_for_selector('#projectError')
    assert ids==['work'] and p.evaluate('current.id')=='note'
    fail=False
    click('saveChoice')
    p.wait_for_selector('#welcomeAdd')
    assert not ids and revision==2 and not p.is_visible('.shell')
    calls.clear()
    p.set_viewport_size(dict(width=375,height=750))
    p.reload()
    p.wait_for_selector('#welcomeAdd')
    click('projects')
    click('addDrive')
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not calls and not errors,(calls,errors)
    b.close()
    print('OK empty, cancellation, deep link, add, persistence, conflict, removal, mobile')