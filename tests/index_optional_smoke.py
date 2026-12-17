"""Read-only matrix for the optional index. All Drive and OAuth responses are synthetic."""
import hashlib
import json
import editor_smoke as mock
from playwright.sync_api import sync_playwright

def configure(case):
    mock.signed_in = True
    mock.reads.clear()
    mock.rows.clear()
    mock.bodies.clear()
    mock.rows.update(note=mock.doc("note","01 Main.md"), read=mock.doc("read","02 Guide.md"))
    url="https://drive.google.com/open?id=note"
    mock.bodies.update(note="# Main",read="---\ncategory: meeting\n---\n[Main]("+url+")")
    items=[]
    for key,row in mock.rows.items():
        row["sha256Checksum"]=hashlib.sha256(mock.bodies[key].encode()).hexdigest()
        src=key=="read"
        items.append(dict(id=key,sha=("stale" if case=="stale" and src else row["sha256Checksum"]),
            properties={"category":"meeting"} if src else {},refs=[url] if src else [],
            bindings=[[url,"note"]] if src else []))
    if case=="absent": return
    mock.rows["sys"]=dict(id="sys",name=".index",parents=["work"],mimeType=mock.folder,version="1")
    def add(key,name,body):
        mock.rows[key]=dict(mock.doc(key,name),mimeType="application/json",parents=["sys"])
        mock.bodies[key]=body
    if case=="empty":return
    if case!="index-only":
        cfg={"index":{"refreshMinutes":0},"wiki":{}}
        if case in ("scope","duplicate"):cfg["index"]["excludePaths"]=["02 Guide.md"]
        add("config","config.json","{" if case=="invalid-config" else json.dumps(cfg))
    if case=="duplicate-config":
        add("cfg2","config.json",json.dumps(cfg))
    if case=="compact":
        items[1]["bindings"]=[]
    if case=="config-only":return
    data=json.dumps(dict(format=2,driveId="work",documents=items))
    add("idx","index.json","{" if case=="corrupt" else data)
    if case=="duplicate": add("idx2","index.json",data)

def test_matrix():
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for case in ("absent","config-only","valid","compact","stale","corrupt","scope","empty","index-only","duplicate","duplicate-config","invalid-config"):
            configure(case)
            p=browser.new_page()
            p.set_default_timeout(6000)
            p.on("pageerror",lambda err:mock.errors.append(str(err)))
            p.route("**/*",mock.serve)
            p.goto(mock.origin+"/?project=work")
            p.wait_for_function("()=>['cloud','pending'].includes(mode) && !busy && !syncing && !document.getElementById('progress').textContent")
            state=p.evaluate("""()=>({
                mode,id:current?.id,count:entries.length,coverage:Knowledge.searchOptions().count,
                backlinks:$("backlinks").childElementCount,category:Knowledge.searchOptions().keys.includes("category"),
                titleHit:!!entries.find(d=>Knowledge.matches(d,"guide",null)),
                warning:$("status").textContent.includes("갱신 지연")
            })""")
            bodies=[k for k,kind in mock.reads if kind=="body"]
            print(case,state,bodies)
            assert "read" not in bodies and not mock.writes and not mock.errors
            if case in ("absent","config-only","valid","compact","stale","corrupt","scope","duplicate"):
                assert state["id"]=="note" and state["mode"]=="cloud"
                assert state["titleHit"]==(case not in ("scope","duplicate"))
                assert state["count"]==(1 if case in ("scope","duplicate") else 2)
                assert state["coverage"]==(2 if case in ("valid","compact") else 1)
                assert state["category"]==(case in ("valid","compact"))
                assert state["backlinks"]==(1 if case in ("valid","compact") else 0)
                if case=="absent":
                    p.evaluate("()=>openDoc(byId.get('read'))")
                    p.locator("#preview a").first.click()
                    p.wait_for_function("()=>current.id==='note' && !busy")
                    assert p.evaluate("Knowledge.complete && $('backlinks').childElementCount===1")
            elif case in ("empty","invalid-config","duplicate-config","index-only"):
                assert state["mode"]=="pending" and not state["count"] and not bodies.count("note")
            if case=="config-only":
                assert not state["warning"] and "idx" not in bodies
            if case=="duplicate":
                assert "idx" not in bodies and "idx2" not in bodies
                assert "기본 보기" in p.inner_text("#status")
            if case=="stale":
                assert "1/2" in p.inner_text("#syncLabel")
            if case=="corrupt":
                assert state["warning"]
            if case in ("valid","compact"):
                assert "idx" in bodies and not state["warning"]
            if case=="absent":
                assert bodies==["note"] and not state["warning"]
            if case=="scope":
                assert not state["category"] and not state["backlinks"]
            p.close()
        browser.close()

if __name__=="__main__":
    test_matrix()
