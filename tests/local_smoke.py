"""Use a loopback server and synthetic Google responses. Never load account credentials."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, subprocess
from urllib.parse import urlsplit
root=Path(__file__).resolve().parents[1]
env={**os.environ,"GD_CLIENT_ID":"mock","GD_NAME":"Team Journal","GD_DOMAIN":"","GD_GOOGLE_SECRET":"secret-sentinel"}
server=subprocess.Popen(["node","local.cjs"],cwd=root,env=env,stdout=subprocess.PIPE)
try:
    assert b'localhost:8790' in server.stdout.readline()
    with sync_playwright() as p:
        b=p.chromium.launch()
        page=b.new_page()
        page.set_default_timeout(4500)
        origin="http://localhost:8790"
        def serve(route):
            u=urlsplit(route.request.url)
            if u.hostname=="localhost":return route.continue_()
            if u.hostname=="accounts.google.com":
                return route.fulfill(content_type="text/javascript",body="""window.google={accounts:{oauth2:{initTokenClient(o){
                  return {requestAccessToken(){o.callback({access_token:"mock",scope:o.scope,expires_in:3600})}}
                }}}}""")
            data={"sub":"test","email":"person@example.org","email_verified":True} if u.hostname=="openidconnect.googleapis.com" else {"drives":[],"files":[]}
            assert u.hostname in ("openidconnect.googleapis.com","www.googleapis.com")
            return route.fulfill(json=data,headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Authorization,Content-Type"})
        page.route("**/*",serve)
        page.goto(origin)
        assert page.title()=="Team Journal"
        assert "secret-sentinel" not in page.request.get(origin+"/config.js").text()
        assert page.request.get(origin+"/api/session.js").status==404
        page.click("#signIn")
        page.wait_for_selector("#welcomeAdd")
        assert page.evaluate("Drive.active && !wikiConfig.serverSession")
        b.close()
        print("OK localhost, optional domain, token client, branding, public files only")
finally:
    server.terminate()
    server.wait()
