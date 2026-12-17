"""Read-only simulated Drive. No real account, documents or uploads."""
from base64 import b64decode
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright
import editor_smoke as mock

mock.signed_in=True
mock.bodies["note"]="# Test\n\n"+"\n\n".join(
    f"![{i}](https://drive.google.com/open?id={i})"
    for i in ["inside","cross","cross","excluded","denied","gone"]
)+"\n\n[manual](https://drive.google.com/open?id=pdf)"
def asset(i, parent="other", mime="image/png"):
    return dict(mock.doc(i,i+".png"),mimeType=mime,parents=[parent],driveId="other")
mock.rows["inside"]=dict(asset("inside","work"),driveId="work")
rows={i:asset(i,"folder") for i in ["cross","excluded","denied"]}
rows["denied"]["capabilities"]["canDownload"]=False
rows["folder"]=asset("folder",mime=mock.folder)
rows["folder"]["name"]="assets"
rows["pdf"]=dict(asset("pdf",mime="application/pdf"),name="manual.pdf")
calls=[]
def serve(route):
    r=route.request
    u=urlsplit(r.url)
    q=parse_qs(u.query)
    i=u.path.split("/")[-1]
    h={"Access-Control-Allow-Origin":mock.origin}
    if u.hostname=="www.googleapis.com" and r.method=="GET":
        if q.get("driveId")==["other"] and i=="files":
            query=q["q"][0]
            assert "in parents" in query
            folder="name = '.index'" in query
            calls.append("settings" if folder else "config")
            f=dict(asset("sys",mime=mock.folder),name=".index") if folder else dict(asset("cfg","sys","application/json"),name="config.json")
            return route.fulfill(json={"files":[f]},headers=h)
        if i=="cfg":
            return route.fulfill(json={"index":{"refreshMinutes":0,"excludePaths":["assets/excluded.png"]}},headers=h)
        if i in rows or i in ["inside","gone"]:
            if "alt" in q:
                calls.append(i)
                return route.fulfill(body=b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="),content_type="image/png",headers=h)
            if i=="gone":return route.fulfill(status=404,json={},headers=h)
            return route.fulfill(json=rows.get(i,mock.rows["inside"]),headers=h)
    return mock.serve(route)

with sync_playwright() as pw:
    b=pw.chromium.launch()
    p=b.new_page()
    p.on("pageerror",lambda e: mock.errors.append(str(e)))
    p.route("**/*",serve)
    p.goto(mock.origin+"/?project=work&doc=note")
    p.wait_for_function("""()=>document.querySelectorAll('#preview img.missing').length===3 &&
        [...document.querySelectorAll('#preview img')].filter(i=>i.naturalWidth===1).length===3""",timeout=9000)
    assert not set(calls).intersection({"excluded","denied","gone"})
    assert calls.count("settings")==calls.count("config")==calls.count("cross"),calls
    p.locator("#preview a").filter(has_text="manual").click()
    p.locator("#crossOriginal").wait_for()
    assert p.locator("#crossOriginal").get_attribute("href").endswith("?id=pdf")
    assert not mock.errors and not mock.writes
    b.close()
    print("OK: image, cross-drive, duplicate, exclusion, denial, 404, PDF",calls)
