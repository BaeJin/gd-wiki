"""Run node desktop.cjs first. All file handles below are synthetic."""
from pathlib import Path
from playwright.sync_api import sync_playwright
url=(Path(__file__).resolve().parents[1]/'dist'/'GD Wiki.html').as_uri()
with sync_playwright() as tool:
    browser=tool.chromium.launch()
    page=browser.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)[:130]))
    page.on("request",lambda req:errors.append(req.url[:80]) if req.url.startswith("http") else None)
    page.set_default_timeout(4000)
    page.goto(url)
    assert page.evaluate("typeof window.showDirectoryPicker")=="function"
    page.click("#tryDemo")
    page.wait_for_selector("#preview h1")
    page.locator("#preview a").first.click()
    page.wait_for_selector('#preview h1:has-text("회의 기록")')
    page.reload()
    page.evaluate("""() => {
        window.bodyText='# A';
        window.showDirectoryPicker=async()=>({name:'sample',async *values(){
          yield {kind:'file',name:'A.md',getFile:async()=>new File([window.bodyText],'A.md'),
            requestPermission:async()=>'granted',createWritable:async()=>({
              write:async t=>window.bodyText=t,close:async()=>{},abort:async()=>{}
            })};
        }});
    }""")
    page.click("#openFolder")
    page.wait_for_selector("#preview h1")
    page.click("#edit")
    page.click("#rawMode")
    page.fill("#source","# Saved")
    page.click("#save")
    page.wait_for_selector('#preview h1:has-text("Saved")')
    assert page.evaluate("window.bodyText")=="# Saved"
    page.click("#edit")
    page.click("#richMode")
    page.wait_for_selector("#richHost [contenteditable=true]")
    page.click("#rawMode")
    page.fill("#source","# Draft")
    page.evaluate("window.bodyText='# Someone else'")
    page.click("#save")
    page.wait_for_selector("#conflict")
    assert page.evaluate("window.bodyText")=="# Someone else"
    assert not errors, errors
    browser.close()
    print('OK desktop demo, navigation, local save, rich editor, conflict, no network')
