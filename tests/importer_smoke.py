"""Exercise the standalone converter with an invented archive and browser-private storage."""
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "importer"
buf = BytesIO()
with ZipFile(buf, "w", ZIP_DEFLATED) as z:
    z.writestr("Guide " + "a"*32 + ".html", """<html><head><title>Guide</title></head>
    <body><article class="page" id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"><header><h1 class="page-title">Guide</h1></header>
    <div class="page-body"><p>Welcome aboard</p><a href="Guide/sample.txt">Sample</a></div>
    </article></body></html>""")
    z.writestr("Guide/sample.txt", "original attachment")
with sync_playwright() as w:
    browser = w.chromium.launch()
    p = browser.new_page()
    errors = []
    standalone=root.parent / 'dist' / 'GD-Wiki-Importer.html'
    p.on("pageerror", lambda err: errors.append(str(err)[:150]))
    from urllib.parse import unquote, urlsplit
    def handle(route):
        url = urlsplit(route.request.url)
        if url.hostname == 'converter.test' and url.path=='/converter.html':
            return route.fulfill(path=standalone)
        if url.hostname == 'converter.test' and unquote(url.path[1:]) in {x.name for x in root.iterdir()}:
            return route.fulfill(path=root / unquote(url.path[1:]))
        if url.scheme in ('http', 'https'):
            errors.append(url.hostname)
            return route.abort()
        return route.continue_()
    p.route('**/*', handle)
    p.goto((root / "Notion 가져오기.html").as_uri())
    assert p.evaluate("typeof importArchive==='function' && !!ObsidianImporter.NotionImporter")
    p.goto(standalone.as_uri())
    assert p.evaluate("typeof importArchive==='function' && !!ObsidianImporter.NotionImporter")
    # Origin-private storage requires an HTTP origin. Serve the same bytes in memory.
    p.goto("https://converter.test/converter.html")
    p.evaluate("window.showDirectoryPicker=()=>navigator.storage.getDirectory()")
    p.set_input_files("#zip", dict(name="sample.zip", mimeType="application/zip", buffer=buf.getvalue()))
    p.click("#start")
    p.wait_for_selector("#start:enabled", timeout=8000)
    result = p.inner_text("#status")
    print(result, errors)
    data = p.evaluate("""async()=> {
        const files={};
        async function list(d){
          for await(const h of d.values()){
            if(h.kind==='directory')await list(h);
            else files[h.name]=await (await h.getFile()).text();
          }
        }
        await list(await navigator.storage.getDirectory());
        return files;
    }""")
    assert not errors and "실패 0개" in result
    assert "Welcome aboard" in data["Guide.md"] and data["sample.txt"]=="original attachment"
    assert "sample.txt" in data["Guide.md"]
    browser.close()
