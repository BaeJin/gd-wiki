"""Local-only browser smoke test using synthetic Drive and OAuth responses."""
import json
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

public = Path(__file__).resolve().parents[1] / 'public'
origin = 'https://wiki.example.org'
folder = 'application/vnd.google-apps.folder'
user = dict(sub='one', email='test@example.org', hd='example.org', email_verified=True)
bodies = {'note':'# 업무 기록\n\n첫 문서', 'read':'# 읽기 전용'}
writes,errors = [],[]
reads=[]
trashed={}
signed_in = False
access = "initial"
can_add = True
race = False
expired = False
def doc(key, name):
    return dict(id=key,name=name,parents=['work'],mimeType='text/markdown',version='1',capabilities=dict(canDownload=True,canEdit=key!='read',canModifyContent=key!='read'))
rows = {'note':doc('note','01 업무 기록.md'),'read':doc('read','02 공지.md')}
rows["note"].update(createdTime="2026-12-01T15:00:00Z",modifiedTime="2026-12-09T16:00:00Z",lastModifyingUser={"displayName":"김길동"})
def serve(route):
    global race,expired,signed_in,access
    r=route.request
    u=urlsplit(r.url)
    query=parse_qs(u.query)
    path=u.path
    def send(data,status=200):
        route.fulfill(status=status,json=data,headers={'Access-Control-Allow-Origin':origin})
    if u.hostname=='wiki.example.org':
        if path=='/api/session':
            action=r.post_data_json['action']
            if action=='logout':
                signed_in=False
                return send(dict(ok=True))
            if action=='login':
                assert r.post_data_json['code']=='mock-login'
                signed_in=True
            if not signed_in:return send(dict(error='signedOut'),401)
            access='unified' if not writes else 'renewed'
            return send(dict(user=user,access_token=access,expires_in=3600,persistent=True,sessionUntil=4102444800))
        if path=="/config.js":return route.fulfill(content_type="text/javascript",body='window.wikiConfig={clientId:"mock-client",domain:"example.org",serverSession:true,readOnly:false};')
        f=public/(path.strip('/') or 'index.html')
        if f.is_file():return route.fulfill(path=f)
    if u.hostname=='accounts.google.com':
        return route.fulfill(content_type='application/javascript',body="""window.google={accounts:{oauth2:{
          initCodeClient(opts){return {requestCode(){
            window.loginScope=opts.scope;
            window.logins=(window.logins||0)+1;
            opts.callback({code:'mock-login'});
          }}}
        }}}""")
    if u.hostname!='www.googleapis.com':return route.abort()
    if r.method=='OPTIONS':
        return route.fulfill(status=204,headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'PUT, GET, POST, PATCH','Access-Control-Allow-Headers':'Content-Type, Authorization, If-Match'})
    if r.method=='GET':
        assert r.headers['authorization']=='Bearer '+access
        if query.get('spaces')==['appDataFolder']:return send({'files':[dict(id='prefs',version='1')]})
        if path.endswith('/files/prefs'):return send({'format':1,'driveIds':['work']})
        if path.endswith('/drives'):return send({'drives':[dict(id='work',name='테스트 프로젝트')]})
        if path.endswith('startPageToken'):return send({'startPageToken':'1'})
        if path.endswith('/changes') or (path.endswith('/files') and 'corpora' in query):
            fields=query['fields'][0]
            assert all(k in fields for k in ('createdTime','modifiedTime','lastModifyingUser(displayName)','size'))
            assert 'emailAddress' not in fields
        if path.endswith('/changes'):return send({'changes':[dict(fileId=k,file=v) for k,v in rows.items()],'newStartPageToken':'2'})
        if path.endswith('/files'):
            q=query['q'][0]
            if ' in parents' in q and 'corpora' in query:
                return send({'files':[v for v in rows.values() if v['parents']==[q.split("'")[1]]]})
            return send({'files':[] if ' in parents' in q else list(rows.values())})
        key=path.split('/')[-1]
        if key=='work':return send(dict(id='work',mimeType=folder,capabilities={'canAddChildren':can_add}))
        reads.append((key,'body' if 'alt' in query else 'meta'))
        if key=='restricted':return send({},403)
        if key in trashed:
            return send(dict(trashed[key],etag='"v'+trashed[key]['version']+'"'))
        if key not in rows:return send({},404)
        if query.get('alt')==['media']:return route.fulfill(body=bodies[key],headers={'Access-Control-Allow-Origin':origin})
        return send(dict(rows[key],etag='"v'+rows[key]['version']+'"'))
    assert r.headers['authorization']=='Bearer '+access
    writes.append(r.method)
    if r.method=='PATCH':
        key=path.split('/')[-1]
        if path.startswith('/drive/v3/files/'):
            assert query['supportsAllDrives']==['true']
            if r.post_data_json=={'trashed':False}:
                assert key=='parent' and r.headers['if-match']=='"v'+trashed[key]['version']+'"'
                old=trashed.pop(key)
                rows[key]=dict(old,trashed=False,explicitlyTrashed=False,version=str(int(old['version'])+1))
                return send(rows[key])
            assert r.post_data_json=={'trashed':True}
            assert key=='parent' and r.headers['if-match']=='"v'+rows[key]['version']+'"'
            if race:
                race=False
                return send({},412)
            old=rows.pop(key)
            trashed[key]=dict(old,driveId='work',trashed=True,explicitlyTrashed=True,version=str(int(old['version'])+1))
            return send(trashed[key])
        assert path.startswith('/drive/v2/files/') and query['supportsAllDrives']==['true']
        row=rows[key]
        assert r.headers['if-match']=='"v'+row['version']+'"' and list(r.post_data_json)==['title']
        if race and key=='parent':
            race=False
            return send({},412)
        row.update(name=r.post_data_json['title'],version=str(int(row['version'])+1))
        return send(dict(id=key,title=row['name'],version=row['version'],etag='"v'+row['version']+'"'))
    if r.method=='PUT':
        assert path.endswith('/files/note')
        assert r.headers['if-match']=='"v'+rows['note']['version']+'"'
        if expired:
            expired=False
            return send({},401)
        if race:
            race=False
            return send({},412)
        bodies['note']=r.post_data_buffer.decode('utf8')
        rows['note']['version']=str(int(rows['note']['version'])+1)
        return send(rows['note'])
    if r.method=='POST' and path=='/drive/v3/files':
        meta=r.post_data_json
        assert meta['mimeType']==folder
        key='folder'+str(len(writes))
        rows[key]=dict(meta,id=key,version='1',capabilities=dict(canAddChildren=True))
        return send(rows[key])
    if r.method=='POST':
        data=r.post_data_buffer.decode('utf8').split('\r\n\r\n')
        meta=json.loads(data[1].split('\r\n')[0])
        assert meta['parents']==['work'] or rows[meta['parents'][0]]['mimeType']==folder
        key='created'+str(len(writes))
        rows[key]=dict(doc(key,meta['name']),parents=meta['parents'])
        bodies[key]=data[2].split('\r\n--')[0]
        return send(rows[key])
    raise AssertionError(r.url)
if __name__ == '__main__':
    pw=sync_playwright().start()
    b=pw.chromium.launch()
    p=b.new_page(viewport={'width':1280,'height':800})
    p.set_default_timeout(4000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',serve)
    # Hold the initial response so that the first paint can be inspected.
    pending=[]
    p.route('**/api/session',lambda route:pending.append(route))
    p.goto(origin)
    assert pending and not p.is_visible('#signIn') and not p.is_visible('main')
    assert p.is_visible('#sessionLoading')
    p.unroute('**/api/session')
    serve(pending.pop())
    p.locator('#signIn').wait_for()
    assert not p.is_visible('#sessionLoading')
    click=lambda key:p.locator('#'+key).click()
    wait=lambda expr:p.wait_for_function(expr)
    click('signIn')
    assert p.evaluate('window.loginScope')=='openid email https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.appdata'
    assert p.evaluate('window.logins')==1
    wait("()=>current?.id==='note' && !busy && !document.getElementById('edit').disabled")
    p.evaluate("()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async url=>{window.copied=url}}})")
    click('driveShortcut')
    assert p.evaluate('window.copied')=='https://drive.google.com/open?id=note'
    assert 'Google Drive' in p.inner_text('#shareNotice')
    click('shareDoc')
    assert p.evaluate('window.copied')==origin+'/?project=work&doc=note'
    assert p.is_visible('#shareNotice') and not writes
    assert p.locator('.doc-actions > #graph').is_visible()
    assert p.locator('.doc-actions > #create').is_visible()
    click('graph')
    assert p.locator('#map').is_visible()
    assert p.get_attribute('#near','aria-pressed')=='true'
    assert p.get_attribute('#whole','aria-pressed')=='false'
    click('whole')
    assert p.get_attribute('#whole','aria-pressed')=='true'
    click('mapClose')
    click('docMore')
    p.keyboard.press('Escape')
    assert p.locator('#docMore').get_attribute('aria-expanded')=='false'
    # The priority depends on the pane, including resizing the navigation.
    priority=['driveShortcut','graph','create']
    for width,count in [(700,3),(650,2),(540,1),(430,0),(690,3)]:
        p.eval_on_selector('.top','(el,w)=>el.style.width=w+"px"',width)
        wait('()=>document.querySelectorAll(".doc-actions > .doc-icon").length==='+str(count+1))
        assert p.locator('.doc-actions > .doc-icon').evaluate_all('els=>els.map(el=>el.id)')==['shareDoc']+priority[:count]
        assert p.locator('#docMenu > *').evaluate_all('els=>els.map(el=>el.id)')==priority[count:]+['deleteDoc']
    p.eval_on_selector('.top','el=>el.style.removeProperty("width")')
    p.set_viewport_size(dict(width=390,height=800))
    wait("()=>document.querySelector('#docMenu #driveShortcut')")
    assert p.locator('#docMenu #driveShortcut').count()==1
    assert p.locator('.doc-actions > #shareDoc').is_visible()
    p.evaluate("()=>{navigator.clipboard.writeText=async()=>{throw Error('blocked')}}")
    click('shareDoc')
    assert p.is_visible('#shareDialog') and not p.is_visible('#shareNotice')
    assert p.input_value('#shareUrl')==origin+'/?project=work&doc=note'
    assert p.eval_on_selector('#shareUrl','el=>el.selectionStart===0 && el.selectionEnd===el.value.length')
    p.keyboard.press('Escape')
    p.evaluate('delete navigator.clipboard')
    assert not p.locator('#create').is_visible() and not p.locator('#graph').is_visible()
    click('docMore')
    assert p.locator('#docMenu #deleteDoc').is_visible()
    assert p.evaluate('document.activeElement.id')=='driveShortcut'
    assert p.locator('#docMenu').evaluate('el=>el.getBoundingClientRect().left>=0 && el.getBoundingClientRect().right<=innerWidth')
    assert p.locator('#docMenu #create').inner_text()=='하위 문서 만들기'
    click('create')
    assert p.locator('#createDialog').is_visible() and not p.locator('#docMenu').is_visible()
    click('cancelCreate')
    wait('()=>!busy')
    click('docMore');click('graph')
    assert p.locator('#map').is_visible() and not p.locator('#docMenu').is_visible()
    assert p.get_attribute('#near','aria-pressed')=='true'
    assert p.get_attribute('#whole','aria-pressed')=='false'
    click('mapClose')
    p.set_viewport_size(dict(width=1280,height=800))
    wait("()=>document.querySelector('.doc-actions > #graph')")
    nav=p.locator('#navigation')
    handle=p.locator('#navResize')
    def resize_nav(x):
        box=handle.bounding_box()
        p.mouse.move(box['x']+6,300)
        p.mouse.down()
        p.mouse.move(x,300,steps=10)
        p.mouse.up()
    resize_nav(410)
    assert nav.bounding_box()['width']==410
    p.mouse.move(410,300)
    p.mouse.down()
    p.mouse.move(80,300,steps=10)
    assert nav.bounding_box()['x']==-130 and p.locator('main').bounding_box()['x']==80
    p.mouse.up()
    wait("()=>getComputedStyle(document.querySelector('#navigation')).visibility==='hidden'")
    assert not nav.is_visible() and p.locator('main').bounding_box()['x']==0
    p.route('**/api/session',lambda route:pending.append(route))
    p.route('**/drive/v3/drives?*',lambda route:pending.append(route))
    p.reload()
    assert pending and not p.is_visible('#signIn') and not p.is_visible('main')
    p.unroute('**/api/session')
    with p.expect_request('**/drive/v3/drives?*'):
        serve(pending.pop())
    p.wait_for_timeout(350)
    assert pending and not p.is_visible('#signIn') and not p.is_visible('main')
    assert p.is_visible('#sessionLoading')
    assert p.inner_text('#sessionLoading').strip()=='GD Wiki'
    assert p.eval_on_selector('#sessionLoading img','el=>el.naturalWidth>0')
    p.unroute('**/drive/v3/drives?*')
    serve(pending.pop())
    wait("()=>!document.getElementById('edit').disabled && !busy && current")
    assert not p.is_visible('#gate') and p.is_visible('main') and not p.evaluate('window.logins')
    assert not nav.is_visible()
    p.set_viewport_size(dict(width=390,height=800))
    wait("()=>document.querySelector('#navigation').getBoundingClientRect().right<=0")
    assert not handle.is_visible()
    click('navEdge')
    wait("()=>document.querySelector('#navigation').getBoundingClientRect().left===0")
    assert nav.bounding_box()['width']==390
    wait("()=>document.querySelector('#navEdge').getBoundingClientRect().right===innerWidth")
    click('navEdge')
    wait("()=>document.querySelector('#navEdge').getBoundingClientRect().left===0")
    click('navEdge')
    wait("()=>document.querySelector('#navEdge').getBoundingClientRect().right===innerWidth")
    p.locator('#files button').filter(has_text='02 공지').click()
    wait("()=>document.querySelector('#navigation').getBoundingClientRect().right<=0")
    click('navEdge')
    p.locator('#files button').filter(has_text='01 업무 기록').click()
    wait("()=>document.querySelector('#navigation').getBoundingClientRect().right<=0")
    p.set_viewport_size(dict(width=1280,height=800))
    wait("()=>document.querySelector('#navEdge').getAttribute('aria-expanded')==='false'")
    p.mouse.move(650,350)
    assert p.locator('#navEdge').is_visible()
    wait("()=>getComputedStyle(document.querySelector('#navEdge')).opacity==='1'")
    click('navEdge')
    wait("()=>document.querySelector('main').getBoundingClientRect().left===410")
    p.mouse.move(3,400)
    assert not p.locator('#navEdge').is_visible()
    assert nav.bounding_box()['width']==410
    handle.press('ArrowLeft')
    assert nav.bounding_box()['width']==394
    resize_nav(288)
    wait("()=>current?.id==='note' && !busy && !syncing")
    before_reads=len(reads)
    click('advanced')
    p.locator('#extraFilters summary').click()
    p.select_option('#driveDate','createdTime')
    p.fill('#driveFrom','2026-12-02')
    p.fill('#driveTo','2026-12-02')
    p.fill('#driveAuthor','길동')
    click('applySearch')
    assert p.locator('#files [data-doc-id="note"]').count()==1 and '공지' not in p.locator('#files').inner_text()
    click('advanced')
    p.select_option('#driveDate','modifiedTime')
    click('applySearch')
    assert p.locator('#files [data-doc-id]').count()==0
    assert len(reads)==before_reads
    click('clearSearch')
    def open_counted(key,expected):
        reads.clear()
        p.locator('[data-doc-id="'+key+'"]').click()
        wait('()=>!busy')
        actual=[kind for doc_id,kind in reads if doc_id==key]
        assert actual==expected,(key,actual)
    full=['meta','body','meta']
    open_counted('read',['meta'])
    rows['note']['capabilities']['canDownload']=False
    open_counted('note',['meta'])
    assert p.evaluate("current.id==='read' && !base.includes('첫 문서')")
    assert not p.evaluate("Knowledge.cache(null,'body:v1:one:work:note')")
    rows['note']['capabilities']['canDownload']=True
    open_counted('note',full)
    open_counted('read',['meta'])
    rows['note']['version']='updated'
    open_counted('note',full)
    rows['note']['version']='1'
    open_counted('read',['meta'])
    open_counted('note',full)
    print('Body reads verified: cached 1, denied 1, missing or changed 3')
    assert not writes and not p.locator('#grantDialog').count()
    click('edit')
    wait('()=>Rich.active && !busy')
    assert not p.locator('#source').is_visible() and not p.locator('#preview').is_visible()
    # One history spans both editors, preview and re-opening a saved file.
    original=p.input_value('#source')
    assert p.is_disabled('#draftUndo') and p.is_disabled('#draftRedo')
    p.locator('.ProseMirror p').first.click()
    p.keyboard.press('End')
    ime=p.context.new_cdp_session(p)
    for syllable in ('ㅎ','하','한'):
        ime.send('Input.imeSetComposition',dict(text=syllable,selectionStart=1,selectionEnd=1))
    ime.send('Input.insertText',dict(text='한'))
    ime.detach()
    wait("()=>document.getElementById('source').value.endsWith('한')")
    p.keyboard.press('Control+z')
    assert p.input_value('#source')==original,p.input_value('#source')
    p.keyboard.type('abc')
    typed=p.input_value('#source')
    assert 'abc' in typed
    p.keyboard.press('Control+z')
    assert p.input_value('#source')==original and not p.evaluate('changed')
    p.keyboard.press('Control+Shift+z')
    assert p.input_value('#source')==typed
    click('rawMode')
    p.locator('#source').evaluate('el=>{el.focus();el.setSelectionRange(2,4)}')
    p.keyboard.insert_text('교체')
    modified=p.input_value('#source')
    click('previewMode')
    click('draftUndo')
    assert p.input_value('#source')==typed and '교체' not in p.inner_text('#preview')
    click('rawMode')
    click('draftRedo')
    assert p.input_value('#source')==modified
    p.keyboard.press('Control+z')
    assert p.eval_on_selector('#source','el=>[el.selectionStart,el.selectionEnd]')==[2,4]
    click('richMode')
    wait('()=>Rich.active && !busy')
    click('draftUndo')
    assert p.input_value('#source')==original and 'abc' not in p.inner_text('.ProseMirror')
    p.keyboard.press('Control+y')
    assert p.input_value('#source')==typed and 'abc' in p.inner_text('.ProseMirror')
    p.keyboard.type('x')
    assert 'abcx' in p.input_value('#source') and p.is_disabled('#draftRedo')
    click('draftUndo')
    click('draftUndo')
    assert p.input_value('#source')==original and not writes
    for selector in ['.ProseMirror h1', '.ProseMirror p']:
        line=p.locator(selector).first
        line.hover()
        top=line.bounding_box()['y']
        line.click(position=dict(x=3,y=16))
        assert abs(line.bounding_box()['y']-top)<1
        wait("""()=> {
          const sel=getSelection()
          if(!sel.rangeCount)return false
          const center=r=>r.top+r.height/2
          const text=center(sel.getRangeAt(0).getBoundingClientRect())
          return ['.prosemirror-virtual-cursor','.milkdown-block-handle[data-show=true] svg'].every(s=>{
            const el=document.querySelector(s)
            return el && Math.abs(center(el.getBoundingClientRect())-text)<1.5
          })
        }""")
    click('rawMode')
    assert p.locator('#source').is_visible() and not p.locator('#preview').is_visible()
    assert not p.locator('#format, #attach').count()
    assert p.locator('.mode-switch button').all_text_contents()==['문서 편집','Markdown 원문','미리보기']
    sample='---\nnotion-id: abc123\n상태: 진행중\n---\n# 제목\n\n[[02 공지|참고]] 및 ![[캡처 01.png]] [링크](../doc%20A.md) 본문\n\n| 항목 | 상태 |\n| --- | --- |\n| **A** | 진행 |\n\n- [ ] 회의\n- [x] 결정\n'
    p.fill('#source',sample)
    p.set_viewport_size(dict(width=360,height=800))
    assert p.locator('.mode-switch').evaluate('el=>el.getBoundingClientRect().right<=innerWidth && el.scrollWidth<=el.clientWidth')
    p.set_viewport_size(dict(width=1280,height=800))
    click('richMode')
    wait('()=>Rich.active && !busy')
    p.locator('#metaBox summary').click()
    p.locator('#yamlText').click()
    p.keyboard.press('Control+End')
    p.keyboard.type('123')
    assert '진행중123' in p.input_value('#source')
    click('draftUndo')
    assert p.input_value('#source')==sample and p.input_value('#yamlText').endswith('진행중')
    assert p.locator('.milkdown-table-block').count()==1 and p.locator('.milkdown-list-item-block').count()==2
    p.locator('.ProseMirror p').first.click()
    p.keyboard.press('End')
    p.keyboard.insert_text(' 추가')
    assert p.input_value('#source')==sample.replace('본문','본문 추가')
    p.keyboard.type(' [[')
    p.locator('#wikiSuggest button').first.wait_for()
    p.keyboard.press('Enter')
    assert '본문 추가 [02 공지](https://drive.google.com/open?id=read)' in p.input_value('#source'),p.input_value('#source')
    p.keyboard.press('Enter')
    p.keyboard.type('/')
    p.locator('.menu-group li',has_text="체크리스트").first.click()
    p.keyboard.insert_text('검토')
    draft=p.input_value('#source')
    assert '[ ] 검토' in draft
    click('previewMode')
    assert p.locator('#preview a',has_text='02 공지').get_attribute('href').endswith('&doc=read')
    assert '검토' in p.inner_text('#preview') and 'abc123' not in p.inner_text('#preview')
    assert not p.locator('#richPane').is_visible() and not p.locator('#source').is_visible()
    click('richMode')
    assert p.input_value('#source')==draft and p.locator('#richPane').is_visible()
    click('rawMode')
    assert '[[02 공지|참고]]' in p.input_value('#source')
    p.fill('#source','# A 저장')
    click('previewMode')
    assert p.locator('#preview').is_visible() and not p.locator('#source').is_visible()
    click('rawMode')
    assert p.input_value('#source')=='# A 저장'
    click('previewMode')
    wait("()=>document.querySelector('#preview h1')?.textContent==='A 저장'")
    p.keyboard.press('Control+s')
    wait('()=>!editing && !busy')
    assert bodies['note']=='# A 저장'
    click('edit')
    wait("()=>Rich.active && !busy")
    click('draftUndo')
    assert p.evaluate('changed') and p.input_value('#source')!='# A 저장'
    assert bodies['note']=='# A 저장' and writes==['PUT']
    click('draftRedo')
    assert not p.evaluate('changed') and p.input_value('#source')=='# A 저장'
    assert p.inner_text('.ProseMirror h1')=='A 저장'
    p.locator('.ProseMirror h1').click()
    p.keyboard.press('End')
    p.keyboard.insert_text(' B 작성')
    assert p.input_value('#source').strip()=='# A 저장 B 작성'
    draft=p.input_value('#source')
    bodies['note']='# A 최신'
    rows['note']['version']='3'
    click('save')
    p.locator('#conflict').wait_for()
    assert writes==['PUT'] and p.input_value('#source')==draft
    click('compare')
    p.locator('#compareDialog').wait_for()
    assert p.locator('#remoteText').inner_text()=='# A 최신'
    assert p.locator('#draftText').inner_text().strip()==draft.strip()
    click('closeCompare')
    assert p.locator('#copyDrive,#download').count()==0
    assert writes==['PUT'] and bodies['note']=='# A 최신' and p.input_value('#source')==draft
    p.on('dialog',lambda d:d.accept())
    click('reload')
    wait("()=>!editing && !busy")
    assert p.locator('#preview h1').inner_text()=='A 최신'
    click('edit');click('rawMode')
    assert p.is_disabled('#draftUndo') and p.is_disabled('#draftRedo')
    p.fill('#source','# C')
    race=True
    click('save');p.locator('#conflict').wait_for()
    assert p.input_value('#source')=='# C' and bodies['note']=='# A 최신'
    click('reload');wait("()=>!busy")
    click('create');p.fill('#newName','새 회의록');click('confirmCreate')
    wait("()=>editing && !busy")
    assert p.input_value('#source').startswith('# 새 회의록')
    assert p.evaluate('current.path')=='01 업무 기록/새 회의록.md'
    assert bodies['note']=='# A 최신'
    click('edit')
    p.locator('[data-doc-id="note"]').click()
    wait("()=>!busy && current.id==='note'")
    assert p.locator('#childList button').all_text_contents()==['새 회의록']
    click('edit');click('rawMode')
    p.fill('#source','# A 최신\n\n[[새 회의록]]')
    p.locator('#unlinkedChildren').wait_for(state='hidden')
    p.fill('#source','# A 최신')
    p.locator('#unlinkedChildren').wait_for()
    click('edit');wait("()=>!busy")
    p.locator('[data-doc-id="read"]').click()
    wait("()=>!busy && current.id==='read'")
    assert p.locator('#edit').is_disabled()
    p.locator('[data-doc-id="note"]').click()
    wait("()=>!busy && canEdit")
    click('edit')
    click('rawMode')
    p.fill('#source','# 권한 변경')
    rows['note']['capabilities']['canModifyContent']=False
    before=len(writes)
    click('save')
    wait("()=>!busy")
    assert len(writes)==before and p.input_value('#source')=='# 권한 변경'
    rows['note']['capabilities']['canModifyContent']=True
    expired=True
    click("save")
    wait("()=>!busy")
    assert len(writes)==before+1 and p.input_value('#source')=='# 권한 변경'
    assert access=="renewed" and p.evaluate("Drive.active")
    click("save")
    wait("()=>!busy")
    assert bodies['note']=='# 권한 변경'
    click('edit');wait("()=>editing && !busy")
    p.locator('.ProseMirror').first.click()
    p.keyboard.press('Control+End')
    p.keyboard.press('Enter')
    p.keyboard.type('/')
    with p.expect_file_chooser(timeout=5000) as picker:
        p.locator('.menu-group li',has_text="이미지 업로드").first.click(timeout=4500)
    picker.value.set_files(dict(name='image.png',mimeType='image/png',buffer=b'png'))
    wait("()=>!busy && document.querySelector('#source').value.includes('](https://drive.google.com/open?id=created')")
    assert writes[-1]=='POST' and rows['created'+str(len(writes))]['name'].endswith('.png')
    uploaded=p.input_value('#source')
    before=len(writes)
    click('draftUndo')
    assert '](https://drive.google.com/open?id=created' not in p.input_value('#source') and len(writes)==before
    click('draftRedo')
    assert p.input_value('#source')==uploaded and len(writes)==before
    click('rawMode')
    p.fill('#source','# 권한 변경 테스트')
    before=len(writes)
    can_add=False
    p.set_input_files('#imageFile',dict(name='test.png',mimeType='image/png',buffer=b'png'))
    wait("()=>!busy")
    assert len(writes)==before
    assert not p.evaluate('window.logins')
    p.evaluate('()=>Drive.expire()')
    assert p.evaluate('!Drive.active && document.body.classList.contains("locked")')
    assert p.input_value('#source')=='# 권한 변경 테스트'
    p.evaluate("()=>Drive.logout()")
    assert not p.evaluate("Knowledge.cache(null,'body:v1:one:work:note')")
    assert not p.evaluate("Knowledge.cache(null,'files:v4:one:work')")
    assert not p.evaluate("Knowledge.cache(null,'relations:v2:one:work')")
    assert not errors,errors
    # A parent and a separate document both link to the child.
    p.close()
    signed_in=True
    rows={'parent':doc('parent','01 안내.md'),'child':doc('child','세부 안내.md'),
          'ref':doc('ref','02 회의록.md'),
          'dir':dict(id='dir',version='1',name='01 안내',parents=['work'],mimeType=folder,capabilities={'canAddChildren':True})}
    rows['child']['parents']=['dir']
    bodies={'parent':'[[세부 안내]]','child':'# 세부 안내','ref':'[세부 안내](https://drive.google.com/open?id=child) [다시](https://drive.google.com/file/d/child/view) [외부](https://drive.google.com/open?id=outside)'}
    p=b.new_page(viewport={'width':1280,'height':800})
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',serve)
    p.goto(origin+'/?project=work&doc=parent')
    wait('()=>current?.id==="parent" && !busy && !syncing')
    def visit(key):
        p.evaluate('key=>openDoc(byId.get(key))',key)
        assert p.evaluate('current.id')==key
    visit('child')
    assert not p.locator('#related').is_visible()
    assert p.locator('#path button:visible').all_text_contents()==['01 안내']
    p.locator('#path button:visible').click()
    wait('()=>current.id==="parent" && !busy')
    visit('ref')
    assert p.locator('#preview a',has_text='외부').get_attribute('target')=='_blank'
    p.locator('#preview a',has_text='다시').click()
    wait('()=>current.id==="child" && !busy')
    assert p.locator('#related').is_visible()
    click('backCount')
    assert p.locator('#backlinks button').all_text_contents()==['02 회의록']
    assert p.evaluate('Knowledge.matches(byId.get("parent"),"",{link:"세부 안내"})')
    click('edit')
    wait('()=>Rich.active && !busy')
    for tab in ['richMode','rawMode','previewMode']:
        click(tab)
        assert not p.locator('#related').is_visible()
    click('edit')
    assert p.locator('#related').is_visible()
    p.locator('#backlinks button').click()
    wait('()=>current.id==="ref" && !busy')
    assert not p.locator('#related').is_visible()
    p.evaluate('()=>Knowledge.forget([relationKey()])')
    reads.clear()
    p.reload()
    wait('()=>current?.id==="ref" && !busy && !syncing')
    assert ('ref','body') not in reads
    visit('child')
    assert p.locator('#related').is_visible()
    assert p.locator('#backlinks button').all_text_contents()==['02 회의록']
    assert not errors,errors
    for row in rows.values():row['capabilities']['canRename']=True
    visit('parent')
    click('edit')
    click('rawMode')
    p.fill('#source','작성 중')
    before=len(writes)
    for cancel in ('escape','outside','button','same'):
        click('renameFile')
        assert p.evaluate('document.activeElement.id==="renameName" && window.getSelection().toString()==="01 안내"')
        if cancel!='same':p.fill('#renameName','임시')
        if cancel=='escape':p.keyboard.press('Escape')
        elif cancel=='outside':p.locator('#source').click()
        elif cancel=='button':click('cancelRename')
        else:p.keyboard.press('Enter')
        assert not p.locator('#renameForm').count() and len(writes)==before,cancel
    def rename(name,paired):
        click('renameFile')
        p.locator('#renameName').wait_for(timeout=3500)
        assert ('폴더' in p.inner_text('#renameScope'))==paired
        p.fill('#renameName',name)
        if paired:p.keyboard.press('Enter')
        else:click('confirmRename')
        wait('()=>!busy')
    before=len(writes)
    rename('02 회의록',True)
    assert len(writes)==before
    rows['dir']['capabilities']['canRename']=False
    rename('새 안내',True)
    assert len(writes)==before
    rows['dir']['capabilities']['canRename']=True
    race=True
    rename('새 안내',True)
    assert rows['dir']['name']=='01 안내' and '복원' in p.inner_text('#writeStatus')
    rename('새 안내.md',True)
    assert rows['dir']['name']=='새 안내' and rows['parent']['name']=='새 안내.md',p.inner_text('#writeStatus')
    assert p.input_value('#source')=='작성 중' and bodies['parent']=='[[세부 안내]]'
    assert p.evaluate('byId.get("child").path')=='새 안내/세부 안내.md'
    assert p.evaluate('version===current.version && changed && current.id==="parent"')
    p.evaluate("()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async url=>{window.copied=url}}})")
    click('shareDoc')
    assert p.evaluate('window.copied')==origin+'/?project=work&doc=parent'
    assert p.is_visible('#shareNotice') and p.is_visible('#undoFile')
    assert p.eval_on_selector('#fileNotice','el=>el.getBoundingClientRect().top>=document.querySelector("#shareNotice").getBoundingClientRect().bottom')
    def undo_file():
        assert p.is_visible('#undoFile')
        click('undoFile')
        wait('()=>!busy')
        assert not p.is_visible('#undoFile')
    undo_file()
    assert rows['dir']['name']=='01 안내' and rows['parent']['name']=='01 안내.md',p.inner_text('#fileNoticeText')
    assert p.evaluate('byId.get("child").path')=='01 안내/세부 안내.md'
    assert p.input_value('#source')=='작성 중' and p.evaluate('changed && version===current.version')
    rename('새 안내',True)
    before=len(writes)
    rows['dir']['version']=str(int(rows['dir']['version'])+1)
    undo_file()
    assert len(writes)==before and '변경' in p.inner_text('#fileNoticeText')
    assert p.input_value('#source')=='작성 중'
    p.fill('#source',bodies['parent'])
    click('edit')
    visit('child')
    click('edit')
    wait('()=>Rich.active && !busy')
    rename('새 세부 안내',False)
    assert rows['child']['name']=='새 세부 안내.md' and bodies['child']=='# 세부 안내'
    undo_file()
    assert rows['child']['name']=='세부 안내.md'
    rename('새 세부 안내',False)
    click('dismissNotice')
    assert not p.is_visible('#fileNotice')
    assert p.evaluate('resolveFile("세부 안내",byId.get("parent"))?.id')=='child'
    assert p.evaluate('resolveFile("https://drive.google.com/open?id=child",byId.get("ref"))?.id')=='child'
    click('edit')
    visit('ref')
    p.locator('#preview a',has_text='세부 안내').click()
    wait('()=>current.id==="child" && !busy')
    assert p.locator('#path [aria-current]').inner_text()=='새 세부 안내'
    assert not errors,errors
    visit('parent')
    assert not p.locator('#unlinkedChildren').is_visible()
    # External edits to the folder must be visible without modifying the parent.
    rows['added']=dict(doc('added','외부 문서.md'),parents=['dir'])
    bodies['added']='# 외부 문서'
    rows['plain']=dict(rows['dir'],id='plain',name='일반 폴더')
    rows['inside']=dict(doc('inside','기존 문서.md'),parents=['plain'])
    bodies['inside']='# 기존 문서'
    rows['nested']=dict(rows['dir'],id='nested',name='외부 문서',parents=['dir'])
    rows['deep']=dict(rows['dir'],id='deep',name='긴 경로',parents=['nested'])
    rows['grand']=dict(doc('grand','손자.md'),parents=['deep'])
    rows['hidden']=dict(doc('hidden','권한 제한.md'),parents=['dir'],capabilities={'canDownload':False})
    rows['clip']=dict(doc('clip','clip.mp4'),parents=['deep'],mimeType='video/mp4')
    rows['pdf']=dict(doc('pdf','notes.pdf'),parents=['deep'],mimeType='application/pdf')
    rows['private']=dict(doc('private','private.mp4'),mimeType='video/mp4',capabilities={'canDownload':False})
    bodies['grand']='''# 손자

[Drive 영상](https://drive.google.com/open?id=clip)

[첨부 영상](clip.mp4)

[공유 영상](https://youtu.be/abcdefghijk?t=1m23s)

https://www.youtube.com/shorts/12345678901

[일반 영상](https://www.youtube.com/watch?v=abc12345678)

[일반 파일](https://drive.google.com/open?id=pdf)

[다른 사이트](https://youtube.com.example.org/watch?v=abc12345678)

[제한](https://drive.google.com/file/d/private/view)
'''
    frames=[]
    def player(route):
        frames.append(route.request.url)
        route.fulfill(body='Mock player')
    p.route('https://drive.google.com/file/d/*/preview',player)
    p.route('https://www.youtube-nocookie.com/embed/**',player)
    click('build')
    wait('()=>!busy && !syncing && byId.has("added")')
    assert p.locator('#childList button').all_text_contents()==['외부 문서']
    visit('grand')
    assert not p.locator('#path .middle').first.is_visible()
    p.set_viewport_size(dict(width=390,height=800))
    video=p.locator('#preview .video-toggle')
    frame=p.locator('#preview iframe')
    assert video.count()==5 and not frame.count() and not frames,video.count()
    video.first.click()
    assert frame.get_attribute('src')=='https://drive.google.com/file/d/clip/preview'
    assert p.locator('.video-panel a').get_attribute('href')=='https://drive.google.com/open?id=clip'
    assert frame.bounding_box()['width']<=390
    video.nth(2).click()
    assert frame.count()==1 and frame.get_attribute('src')=='https://www.youtube-nocookie.com/embed/abcdefghijk?start=83'
    assert frame.get_attribute('referrerpolicy')=='origin'
    video.nth(2).click()
    assert not frame.count()
    p.locator('#path .expand-trail').click()
    assert p.locator('#path .middle').first.is_visible()
    assert p.locator('.top').evaluate('el=>el.scrollWidth<=el.clientWidth')
    p.locator('#path .expand-trail').click()
    assert not p.locator('#path .middle').first.is_visible()
    p.set_viewport_size(dict(width=1280,height=800))
    click('edit')
    wait('()=>Rich.active && !busy')
    click('previewMode')
    assert video.count()==5
    video.nth(1).click()
    assert frame.get_attribute('src')=='https://drive.google.com/file/d/clip/preview'
    click('rawMode')
    assert not frame.count() and p.input_value('#source')==bodies['grand']
    click('edit')
    visit('parent')
    click('edit')
    wait('()=>Rich.active && !busy')
    p.locator('.ProseMirror p').first.click()
    p.keyboard.press('End')
    p.keyboard.type(' [[')
    options=p.locator('#wikiSuggest button:not(.new-child)')
    options.first.wait_for(timeout=3000)
    labels=options.all_text_contents()
    assert labels[0]=='외부 문서' and '권한 제한' not in labels,labels
    assert all('/' not in label and not label.endswith('.md') for label in labels),labels
    assert options.first.get_attribute('title').endswith('/외부 문서.md')
    p.keyboard.type('TestNew')
    p.locator('#wikiSuggest .new-child').click(timeout=3000)
    assert p.input_value('#newName')=='TestNew'
    click('confirmCreate')
    wait('()=>!busy')
    new_id='created'+str(len(writes))
    assert rows[new_id]['parents']==['dir']
    assert bodies['parent']=='[[세부 안내]]'
    assert 'https://drive.google.com/open?id='+new_id in p.input_value('#source'),p.input_value('#source')
    assert 'TestNew' not in p.locator('#childList').inner_text()
    p.locator('.ProseMirror p').last.click()
    p.keyboard.press('End')
    p.keyboard.press('Enter')
    p.keyboard.type('/')
    slash=p.locator('.milkdown-slash-menu .menu-groups:visible').first
    slash.wait_for(timeout=3000)
    assert slash.locator('[data-index="0"]').inner_text().strip().endswith('새 페이지 만들기')
    p.keyboard.press('ArrowDown')
    assert slash.evaluate('el=>el.scrollTop')==0
    for _ in range(9):p.keyboard.press('ArrowDown')
    wait('()=>document.querySelector(".milkdown-slash-menu .menu-groups").scrollTop>0')
    p.keyboard.insert_text('문서')
    slash.get_by_text('새 페이지 만들기',exact=True).wait_for(timeout=3000)
    p.keyboard.press('Escape')
    p.keyboard.press('Home')
    p.keyboard.press('Shift+End')
    p.keyboard.type('/')
    p.keyboard.insert_text('페이지')
    slash.get_by_text('새 페이지 만들기',exact=True).click(timeout=3000)
    p.fill('#newName','슬래시 문서')
    click('confirmCreate')
    wait('()=>!busy')
    assert '슬래시 문서' in p.input_value('#source')
    before=len(writes)
    click('draftUndo')
    assert '슬래시 문서' not in p.input_value('#source') and len(writes)==before
    assert rows['created'+str(before)]['name']=='슬래시 문서.md'
    click('draftRedo')
    assert '슬래시 문서' in p.input_value('#source') and len(writes)==before
    assert bodies['parent']=='[[세부 안내]]'
    assert not errors,errors
    # Document rows have no plus button, even for parents with descendants.
    assert p.locator('.leaf-row .folder-more,.branch-row .folder-more').count()==0
    assert p.locator('#deleteDoc').evaluate('el=>el.hidden')
    draft=p.input_value('#source')
    before=len(writes)
    p.evaluate('()=>{void Editor.child(current)}')
    p.fill('#newName','탐색 메뉴 문서')
    click('confirmCreate')
    wait('()=>!busy')
    assert len(writes)==before+1 and rows['created'+str(len(writes))]['parents']==['dir']
    assert p.input_value('#source')==draft and p.evaluate('current.id')=='parent'
    assert set(p.locator('#childList button').all_text_contents())=={'외부 문서','탐색 메뉴 문서'}
    click('previewMode')
    assert p.locator('#childList button').count()==2
    click('rawMode')
    p.fill('#source',draft+'\n\n[외부](https://drive.google.com/open?id=added)\n\n`[[탐색 메뉴 문서]]`')
    wait("()=>document.querySelectorAll('#childList button').length===1")
    assert p.locator('#childList button').inner_text()=='탐색 메뉴 문서'
    p.fill('#source',draft)
    wait("()=>document.querySelectorAll('#childList button').length===2")
    more=p.locator('.folder-more[aria-label="일반 폴더 · 폴더 메뉴"]')
    more.click(timeout=3000)
    menu=p.locator('.folder-menu:popover-open')
    link=menu.get_by_role('button',name='Google Drive 링크 복사')
    wiki=menu.get_by_role('button',name='GD Wiki 링크 복사')
    assert link.is_visible() and wiki.is_visible()
    assert menu.evaluate('el=>el.getBoundingClientRect().right<=innerWidth && el.scrollWidth<=el.clientWidth')
    p.keyboard.press('Escape')
    assert not menu.count()
    p.set_viewport_size(dict(width=390,height=800))
    click('navEdge')
    wait("()=>document.querySelector('#navigation').getBoundingClientRect().left===0")
    more.click()
    assert menu.evaluate('el=>el.getBoundingClientRect().right<=innerWidth && el.getBoundingClientRect().bottom<=innerHeight')
    link.click()
    assert p.evaluate('window.copied')=='https://drive.google.com/drive/folders/plain'
    more.click()
    wiki.click()
    assert p.evaluate('window.copied')==origin+'/?project=work&folder=plain'
    assert not menu.count() and p.input_value('#source')==draft
    click('navEdge')
    p.set_viewport_size(dict(width=1280,height=800))
    more.click()
    menu.get_by_role('button',name='하위 문서 만들기').click(timeout=3000)
    assert '일반 폴더' in p.inner_text('#targetFolder') and p.locator('#createWhere').count()==0
    p.fill('#newName','폴더 안에 생성')
    click('confirmCreate')
    wait('()=>!busy')
    assert rows['created'+str(len(writes))]['parents']==['plain']
    assert p.input_value('#source')==draft
    def subfolder(parent,name):
        parent.click(timeout=3000)
        menu.get_by_role('button',name='하위 폴더 만들기').click(timeout=3000)
        assert p.inner_text('#createTitle')=='하위 폴더 만들기'
        assert p.inner_text('#newNameLabel')=='폴더 이름'
        p.fill('#newName',name)
        click('confirmCreate')
    before=len(writes)
    rows['plain']['capabilities']['canAddChildren']=False
    subfolder(more,'권한 확인')
    wait('()=>!busy')
    assert len(writes)==before and '권한' in p.inner_text('#writeStatus')
    rows['plain']['capabilities']['canAddChildren']=True
    subfolder(more,'빈 하위 폴더')
    wait('()=>!busy')
    directory='folder'+str(len(writes))
    assert len(writes)==before+1 and rows[directory]['parents']==['plain'],p.inner_text('#writeStatus')
    assert rows[directory]['name']=='빈 하위 폴더' and rows[directory]['mimeType']==folder
    assert not any(v['parents']==[directory] for v in rows.values())
    assert p.input_value('#source')==draft
    empty=p.locator('.folder-more[aria-label="빈 하위 폴더 · 폴더 메뉴"]')
    empty.wait_for(timeout=3000)
    subfolder(more,'빈 하위 폴더')
    assert p.is_visible('#createDialog') and len(writes)==before+1
    click('cancelCreate')
    wait('()=>!busy')
    empty.click()
    wiki.click()
    address=p.evaluate('window.copied')
    assert address==origin+'/?project=work&folder='+directory
    recipient=b.new_page(viewport={'width':390,'height':800})
    recipient.route('**/*',serve)
    recipient.on('pageerror',lambda e:errors.append(str(e)))
    recipient.goto(address)
    recipient.wait_for_function("()=>!busy && !syncing && current",timeout=6500)
    assert recipient.url==address,recipient.url
    assert recipient.locator('#files .shared-folder').inner_text()=='빈 하위 폴더'
    assert recipient.locator('#navigation').evaluate('el=>!el.inert')
    assert recipient.locator('#files .empty-folder').is_visible()
    recipient.route('**/config.js',lambda route:route.fulfill(content_type='text/javascript',body='window.wikiConfig={name:"Team Journal",clientId:"mock-client",domain:"example.org",serverSession:true,readOnly:false};'))
    recipient.route('**/files/prefs?*',lambda route:route.fulfill(json={'format':1,'driveIds':[]},headers={'Access-Control-Allow-Origin':origin}))
    recipient.reload()
    recipient.locator('#crossGo').click(timeout=5000)
    recipient.wait_for_function("()=>!busy && !syncing && current",timeout=6500)
    assert recipient.url==address and recipient.locator('#files .shared-folder').inner_text()=='빈 하위 폴더'
    recipient.locator('.folder-more[aria-label="빈 하위 폴더 · 폴더 메뉴"]').click(timeout=3000)
    recipient.evaluate("()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copied=url}}})")
    recipient.get_by_role('button',name='Team Journal 링크 복사',exact=True).click(timeout=3000)
    assert recipient.evaluate('window.copied')==address and 'Team Journal' in recipient.inner_text('#shareNotice')
    recipient.close()
    empty.click()
    menu.get_by_role('button',name='하위 문서 만들기').click()
    assert p.inner_text('#newNameLabel')=='문서 이름'
    assert '일반 폴더/빈 하위 폴더' in p.inner_text('#targetFolder')
    p.fill('#newName','첫 문서')
    click('confirmCreate')
    wait('()=>!busy')
    assert rows['created'+str(len(writes))]['parents']==[directory]
    assert p.input_value('#source')==draft
    # Stale folder inventory and revoked Drive permissions must not write anything.
    before=len(writes)
    for duplicate in (True,False):
        if duplicate:rows['another']=dict(rows['dir'],id='another')
        else:
            del rows['another']
            rows['dir']['capabilities']['canAddChildren']=False
        p.evaluate('()=>{void Editor.child(current)}')
        p.fill('#newName','권한 확인')
        click('confirmCreate')
        wait('()=>!busy')
        assert len(writes)==before and p.input_value('#source')==draft
        assert p.locator('#writeStatus[data-error]').is_visible()
    assert not errors,errors
    p.fill('#source',bodies['parent'])
    click('edit')
    wait('()=>!editing && !busy && !syncing')
    def trash(action='confirmTrash'):
        click('docMore')
        click('deleteDoc')
        assert p.inner_text('#trashPath')=='새 안내.md'
        assert p.evaluate('document.activeElement.id')=='cancelTrash'
        if action=='escape':p.keyboard.press('Escape')
        else:click(action)
        wait('()=>!busy')
    before=len(writes)
    trash('escape')
    trash('cancelTrash')
    trash() # no canTrash
    assert len(writes)==before and '권한' in p.inner_text('#writeStatus')
    rows['parent']['capabilities']['canTrash']=True
    old=rows['parent']['version']
    rows['parent']['version']='99999'
    trash()
    assert len(writes)==before and '버전' in p.inner_text('#writeStatus')
    rows['parent']['version']=old
    race=True
    trash()
    assert p.evaluate('current.id')=='parent' and '중단' in p.inner_text('#writeStatus')
    trash()
    assert len(writes)==before+2 and 'parent' not in rows and 'dir' in rows and 'child' in rows
    assert p.evaluate('!byId.has("parent") && byId.has("child") && current?.id!=="parent"')
    assert p.locator('#files [data-doc-id="parent"]').count()==0 and 'doc=parent' not in p.url
    assert p.locator('.folder-more[aria-label="새 안내 · 폴더 메뉴"]').count()==1
    assert not errors,errors
    assert '휴지통' in p.inner_text('#fileNoticeText')
    before=len(writes)
    undo_file()
    assert '권한' in p.inner_text('#fileNoticeText') and len(writes)==before
    # Simulate another delete with restore permission after a manual Drive recovery.
    rows['parent']=dict(trashed.pop('parent'),trashed=False,explicitlyTrashed=False)
    rows['parent']['capabilities']['canUntrash']=True
    click('build')
    wait('()=>!busy && !syncing && byId.has("parent")')
    visit('parent')
    trash()
    undo_file()
    assert 'parent' in rows and 'parent' not in trashed,p.inner_text('#fileNoticeText')
    assert p.evaluate('current.id==="parent" && byId.has("child")')
    assert 'doc=parent' in p.url and '복원' in p.inner_text('#fileNoticeText')
    trash()
    visit('child')
    click('edit')
    click('rawMode')
    p.fill('#source','다른 문서의 작성본')
    undo_file()
    assert p.evaluate('editing && changed && current.id==="child" && byId.has("parent")')
    assert p.input_value('#source')=='다른 문서의 작성본'
    p.fill('#source',bodies['child'])
    click('edit')
    visit('parent')
    trash()
    before=len(writes)
    trashed['parent']['version']='999998'
    undo_file()
    assert len(writes)==before and '중단' in p.inner_text('#fileNoticeText')
    assert not errors,errors
    # A notice must expire even without any further interaction.
    visit('child')
    click('edit')
    click('rawMode')
    p.clock.install()
    rename('알림 만료',False)
    assert p.is_visible('#undoFile')
    p.clock.fast_forward(15100)
    assert not p.is_visible('#fileNotice') and rows['child']['name']=='알림 만료.md'
    assert not errors,errors
    print("Passed",writes)
    b.close()
    pw.stop()
