const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const config=require("../configure.cjs");
test("Cloud build validates the exact origin and only emits public settings",()=>{
  Object.assign(process.env,{GD_ORIGIN:"https://wiki.example.org",GD_CLIENT_ID:"test-client",GD_DOMAIN:"example.org",GD_GOOGLE_SECRET:"fake-private",GD_SESSION_KEY:"ac".repeat(32)});
  const js=config(true),ctx={window:{}};
  vm.runInNewContext(js,ctx);
  assert.equal(ctx.window.wikiConfig.serverSession,true);
  assert.equal(ctx.window.wikiConfig.domain,"example.org");
  assert.ok(!js.includes("fake-private")&&!js.includes(process.env.GD_SESSION_KEY));
  for(const value of ["","http://wiki.example.org","https://wiki.example.org/path","https://wiki.example.org/"]){
    process.env.GD_ORIGIN=value;
    assert.throws(()=>config(true));
  }
});
