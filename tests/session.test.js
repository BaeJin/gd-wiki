Object.assign(process.env,{GD_ORIGIN:"https://wiki.example.org",GD_CLIENT_ID:"mock-client",GD_DOMAIN:"example.org"});
const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/session");
const origin = "https://wiki.example.org";
const scope = "https://www.googleapis.com/auth/drive";
const granted=scope+" "+scope+".appdata";

async function invoke(body, cookie, from = origin) {
  const res = {
    headers: {},
    setHeader(key, val) { this.headers[key] = val; },
    status(code) { this.code = code; return this; },
    json(payload) { this.data = payload; return this; },
  };
  await handler({
    method: "POST", body,
    headers: { origin: from, "x-gd-wiki": "session", "content-type": "application/json", cookie }
  }, res);
  assert.match(res.headers["Cache-Control"], /no-store/);
  return res;
}
test("Google sessions, account isolation, cookie integrity and expiry", async t => {
  process.env.GD_GOOGLE_SECRET = "fake-secret";
  process.env.GD_SESSION_KEY = "01".repeat(32);
  let time = 1800000000000;
  t.mock.method(Date, "now", () => time);
  let hd = "example.org", revoke = false, allowed = true;
  t.mock.method(global, "fetch", async (url, options) => {
    if (url.endsWith("/userinfo")) return Response.json({
      email: "user@" + hd, hd, sub: "123", email_verified: true,
    });
    assert.equal(url, "https://oauth2.googleapis.com/token");
    const form = options.body;
    assert.equal(form.get("client_secret"), "fake-secret");
    const login = form.get("grant_type") === "authorization_code";
    if (login) assert.equal(form.get("redirect_uri"), origin);
    else assert.equal(form.get("refresh_token"), "confidential-test-value");
    if (revoke) return Response.json({error: "invalid_grant"}, {status: 400});
    return Response.json({scope: allowed ? granted : scope, access_token: "test",
      expires_in: 3600, ...(login && form.get("code") !== "once" ?
        {refresh_token:"confidential-test-value"} : {})});
  });
  const login = {action:"login", code:"valid"};
  const restore = {action:"restore"};
  assert.equal((await invoke(login, "", "https://other.test")).code, 403);
  assert.equal((await invoke(restore)).code, 401);
  const start = await invoke(login);
  assert.equal(start.code, 200);
  assert.equal(start.data.persistent, true);
  assert.equal(start.data.sessionUntil, time / 1000 + 604800);
  assert.ok(!JSON.stringify(start).includes("confidential-test-value"));
  const header = start.headers["Set-Cookie"];
  assert.match(header, /^__Host-gd-session=.*; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
  const cookie = header.split(";")[0];
  assert.equal((await invoke(restore, cookie+"xYz")).code, 401);
  assert.equal((await invoke({...restore,expectedSub:"456"}, cookie)).code, 409);
  time += 86400000;
  const next = await invoke(restore, cookie);
  assert.equal(next.code, 200);
  assert.equal(next.data.sessionUntil, start.data.sessionUntil);
  assert.equal(next.headers["Set-Cookie"], undefined);
  assert.equal((await invoke({...login,code:"once"})).data.persistent, false);
  hd = "other.test";
  assert.equal((await invoke(login)).code, 403);
  hd = "example.org";
  allowed = false;
  assert.equal((await invoke(restore, cookie)).data.error, "scope");
  assert.equal((await invoke(login)).code, 403);
  allowed = true;
  revoke = true;
  for (const action of ["restore","logout"]) {
    const resp = await invoke({action}, cookie);
    assert.match(resp.headers["Set-Cookie"], /Max-Age=0$/);
  }
  revoke = false;
  time += 6 * 86400000;
  assert.equal((await invoke(restore, cookie)).code, 401);
});

test("explicit revocation is scoped to the signed-in account, local logout never revokes", async t => {
  process.env.GD_GOOGLE_SECRET = "mock";
  process.env.GD_SESSION_KEY = "ab".repeat(32);
  let outcome = 200;
  const requests = [];
  t.mock.method(global, "fetch", async (url, options) => {
    if (url.endsWith("/userinfo")) return Response.json({
      email: "test@example.org", email_verified: true, hd: "example.org", sub: "123"
    });
    if (url.endsWith("/token")) return Response.json({
      scope:granted, access_token:"short", expires_in:3600, refresh_token:"private-test", refresh_token_expires_in:3600
    });
    requests.push([url, options.method, options.body.toString(), options.redirect]);
    if (!outcome) throw Error("network");
    return new Response("", { status: outcome });
  });
  const start = await invoke({action:"login", code:"valid"});
  assert.match(start.headers["Set-Cookie"], /Max-Age=(3600|3599)$/);
  const cookie = start.headers["Set-Cookie"].split(";")[0];
  const revoke = {action:"revoke", expectedSub:"123"};
  assert.equal((await invoke(revoke, cookie, "https://other.test")).code, 403);
  assert.equal((await invoke({action:"revoke"}, cookie)).code, 400);
  const mismatch = await invoke({...revoke, expectedSub:"456"}, cookie);
  assert.equal(mismatch.code, 409);
  assert.equal(mismatch.headers["Set-Cookie"], undefined);
  assert.match((await invoke({action:"logout"}, cookie)).headers["Set-Cookie"], /Max-Age=0$/);
  for (const absent of ["", cookie+"xx"]) {
    assert.equal((await invoke({...revoke,token:"ignored"}, absent)).data.revoked, false);
  }
  assert.equal(requests.length, 0);
  for (outcome of [200,400,503,0]) {
    const result = await invoke(revoke, cookie);
    assert.match(result.headers["Set-Cookie"], /Max-Age=0$/);
    assert.deepEqual(result.data,{revoked:outcome===200});
    assert.deepEqual(requests.shift(),["https://oauth2.googleapis.com/revoke","POST","token=private-test","error"]);
  }
});

test("legacy cookies cannot restore a 30-day session", async t => {
  const { createCipheriv,randomBytes } = require("node:crypto");
  process.env.GD_GOOGLE_SECRET = "mock";
  const key = randomBytes(32);
  process.env.GD_SESSION_KEY = key.toString("hex");
  const client = process.env.GD_CLIENT_ID;
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(Buffer.from([origin,client,"example.org",scope,"__Host-gd-session","v1"].join("|")));
  const body = Buffer.concat([cipher.update(JSON.stringify({sub:"123",refresh:"old",exp:Date.now()/1000+2592000})),cipher.final()]);
  const cookie = "__Host-gd-session="+Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64url");
  const mock = t.mock.method(global,"fetch",async()=>new Response(""));
  assert.equal((await invoke({action:"restore"},cookie)).code,401);
  assert.equal(mock.mock.callCount(),0);
  assert.equal((await invoke({action:"revoke",expectedSub:"123"},cookie)).data.revoked,true);
});

test("browser distinguishes explicit sign-out, access loss, cancellation and failed revocation", async () => {
  const fs = require("node:fs"), vm = require("node:vm");
  const source = file => fs.readFileSync(require.resolve("../public/"+file),"utf8");
  const signOut = source("session.js").split("async function signOut()")[1].split('$("logout").onclick')[0];
  for (const mode of ["cancel","local","server","tab","failed"]) {
    const actions = [], alerts = [], cleared = [], revoked = [];
    const wikiConfig = {serverSession:true,domain:"example.org"};
    const context = vm.createContext({
      wikiConfig, window:{wikiConfig, google:{accounts:{oauth2:{
        revoke(token,cb){revoked.push(token);cb({successful:mode==="tab"});}
      }}}},
      document:{body:{classList:{add(){}}}}, $:()=>({close(){}}),
      Knowledge:{clearAccount:async id=>cleared.push(id)},
      confirm:()=>mode!=="cancel",discard:()=>true,alert:s=>alerts.push(s),
      brandName:"GD Wiki",busy:false,changed:false,location:{replace(){}},AbortSignal,setTimeout,clearTimeout,
      fetch:async (url,options)=>{
        const body=JSON.parse(options.body);
        actions.push([body.action,body.expectedSub]);
        if (body.action==="restore") return Response.json({
          user:{email_verified:true,sub:"123",hd:wikiConfig.domain},
          access_token:"in-memory",expires_in:3600,persistent:mode==="server",
          sessionUntil:Date.now()/1000+604800
        });
        return Response.json({revoked:mode==="server"});
      }
    });
    const drive=vm.runInContext(source("drive.js")+"\nasync function signOut()"+signOut+"\nDrive",context);
    await drive.login(true);
    if(mode==="local") await drive.logout();
    else await context.signOut();
    assert.equal(drive.active,mode==="cancel");
    drive.expire();
    assert.deepEqual(actions,mode==="cancel"?[["restore",undefined]]:
      [["restore",undefined],[mode==="local"?"logout":"revoke","123"]]);
    assert.deepEqual(revoked,["tab","failed"].includes(mode)?["in-memory"]:[]);
    assert.deepEqual(cleared,mode==="cancel"?[]:["123"]);
    assert.equal(alerts.length,mode==="failed"?1:0);
  }
});
