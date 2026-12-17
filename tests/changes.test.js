const test=require("node:test"),assert=require("node:assert/strict");
const {synchronize}=require("../publisher/changes.cjs");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {hash}=require("../publisher/build.cjs");
const drive="mockDrive", token="not-real", docs=[{id:"a"}];
const previous={driveId:drive,changes:{account:hash("member"),page:"start"},
  documents:[{id:"a",sha:"old",drive:{version:"1"}},{id:"b",sha:"gone",drive:{version:"1"}}]};
function api(fn,account="member") {
  return async(url,opts)=>{
    assert.equal(opts.headers.Authorization,"Bearer "+token);
    const u=new URL(url),q=u.searchParams;
    if (u.pathname.endsWith("/about")) return Response.json({user:{permissionId:account}});
    assert.equal(q.get("driveId"),drive);
    return fn(u.pathname.split("/").pop(),q);
  };
}
test("changes replay all pages and refresh only changed API metadata",async()=>{
  const request=api((name,q)=>{
    assert.equal(name,"changes");
    assert.equal(q.get("includeRemoved"),"true");
    if(q.get("pageToken")==="start") return Response.json({changes:[
      {changeType:"file",fileId:"b",removed:true}],nextPageToken:"more"});
    assert.equal(q.get("pageToken"),"more");
    return Response.json({changes:[{changeType:"file",fileId:"a",file:{id:"a",version:"2",sha256Checksum:"changed"}}],newStartPageToken:"end"});
  });
  const r=await synchronize({drive,token,previous,docs,request});
  assert.equal(r.mode,"delta");
  assert.equal(r.cursor.page,"end");
  assert.equal(r.files.get("a").version,"2");
  assert.equal(r.files.has("b"),false);
  assert.equal(previous.changes.page,"start");
});
for(const which of ["account","cursor","folder","access","incomplete"]) test("Drive delta "+which,async()=>{
  const calls=[];
  const request=api((name,q)=>{
    calls.push(name);
    if(name==="startPageToken") return Response.json({startPageToken:"fresh"});
    if(name==="files") return Response.json({files:[{id:"a",sha256Checksum:"ok"}]});
    if(which==="folder") return Response.json({changes:[{changeType:"file",fileId:"f",file:{mimeType:"application/vnd.google-apps.folder"}}]});
    if(which==="incomplete") return Response.json({changes:[]});
    return new Response(null,{status:which==="access"?403:410});
  },which==="account"?"other":"member");
  const action=synchronize({drive,token,previous,docs,request});
  if(["access","incomplete"].includes(which)) {
    await assert.rejects(action);
    assert.deepEqual(calls,["changes"]);
  } else {
    assert.equal((await action).cursor.page,"fresh");
    assert.deepEqual(calls,which==="account"?["startPageToken","files"]:["changes","startPageToken","files"]);
  }
});
test("publish persists private cursor only after success and keeps repair pair across publishes",t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"gd-delta-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const mount=path.join(root,drive),sys=path.join(mount,".index");
  fs.mkdirSync(sys,{recursive:true});
  fs.writeFileSync(mount+":user.drive.id",drive);
  fs.writeFileSync(path.join(sys,"config.json"),'{"refreshMinutes":0,"wiki":{"home":"a"}}');
  const note="[report](https://drive.google.com/open?id=b)";
  for (const [id,body] of [["a",note],["b","report"]]) {
    fs.writeFileSync(path.join(mount,id+".md"),body);
    fs.writeFileSync(path.join(mount,id+".md:user.drive.id"),id);
  }
  const hook=path.join(root,"mock.cjs");
  fs.writeFileSync(hook,[
    'const files='+JSON.stringify([{id:"a",sha256Checksum:hash(note),version:"1"},{id:"b",sha256Checksum:hash("report"),version:"1"}]),
    'global.fetch=async url=>{const u=new URL(url);switch(u.pathname.split("/").pop()){',
    'case "about":return Response.json({user:{permissionId:"member"}});',
    'case "startPageToken":return Response.json({startPageToken:"firstCursor"});',
    'case "files":return Response.json({files});',
    'case "changes":return Response.json({changes:[{changeType:"file",fileId:"b",removed:true},{changeType:"file",fileId:"c",file:{...files[1],id:"c"}}],newStartPageToken:"nextCursor"});',
    'default:throw Error("unexpected");}}'
  ].join("\n"));
  const run=(publish=true)=>JSON.parse(execFileSync(process.execPath,["--require",hook,require.resolve("../publisher/build.cjs"),"--drive",mount,...(publish?["--publish"]:[])],
    {env:{...process.env,LOCALAPPDATA:root,GD_DRIVE_METADATA_TOKEN:token},encoding:"utf8",stdio:"pipe"}));
  const cache=()=>JSON.parse(fs.readFileSync(path.join(root,"GDWiki",drive+".json")));
  assert.equal(run().inventory,"full");
  fs.writeFileSync(path.join(mount,"b.md"),"not synced");
  fs.writeFileSync(path.join(mount,"b.md:user.drive.id"),"c");
  assert.throws(()=>run(),/metadata and synced file differ/);
  assert.equal(cache().changes.page,"firstCursor");
  fs.writeFileSync(path.join(mount,"b.md"),"report");
  fs.writeFileSync(path.join(mount,"b.md:user.drive.id"),"c");
  assert.equal(run(false).inventory,"delta");
  assert.equal(cache().changes.page,"firstCursor");
  assert.equal(run().repairCandidates,1);
  assert.equal(run().repairCandidates,1);
  assert.equal(cache().changes.page,"nextCursor");
  assert.deepEqual(cache().suggestions,[{from:"b",to:"c",reason:"path+sha"}]);
  assert.doesNotMatch(fs.readFileSync(path.join(sys,"index.json"),"utf8"),/Cursor|suggestions|not-real|missingTargets|member/);
});

test("duplicate content, excluded paths and returning originals do not trigger repairs",()=>{
  const {inspect}=require("../publisher/references.cjs");
  const rules={allows:p=>!p.startsWith("excluded/")};
  const docs=[{id:"src",refs:["gone"],path:"source.md",sha:"src"},
    {id:"copy1",path:"1.md",sha:"same",refs:[]},{id:"copy2",path:"2.md",sha:"same",refs:[]}];
  const run=(path,now=docs)=>inspect(now,{documents:[{id:"gone",path,sha:"same"}]},rules,x=>x,new Set(now.map(d=>d.id)));
  assert.equal(run("old.md").issues[0].ambiguousHashes,2);
  assert.deepEqual(run("old.md").pending,[]);
  assert.deepEqual(run("excluded/old.md",docs.slice(0,2)).pending,[]);
  assert.deepEqual(run("old.md",docs.slice(0,2)).pending,[{from:"gone",to:"copy1",reason:"sha"}]);
  assert.equal(run("1.md",[...docs,{id:"gone",path:"elsewhere.md",sha:"abc",refs:[]}]).unavailable,0);
});
