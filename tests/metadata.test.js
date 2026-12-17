const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {execFileSync} = require("node:child_process");
const {fetchMetadata, snapshot} = require("../publisher/metadata.cjs");

test("Drive snapshots match by id and hash and exclude user data", async () => {
  let calls = 0;
  const found = await fetchMetadata("sample", "mock", async url => {
    const args = new URL(url).searchParams;
    assert.equal(args.get("driveId"),"sample");
    assert.doesNotMatch(args.get("fields"),/User|email/);
    calls++;
    return Response.json(args.has("pageToken") ? {files:[{
      id:"test",sha256Checksum:"hash",createdTime:"2026-11-01T10:00:00Z",
      modifiedTime:"2026-12-01T10:00:00Z",version:"9",mimeType:"text/markdown",
      lastModifyingUser:{displayName:"private"}
    }]} : {files:[],nextPageToken:"more"});
  });
  assert.equal(calls,2);
  const stat = {size:53,mtimeMs:10000};
  const info = snapshot(found.get("test"),stat,"hash");
  assert.equal(info.version,"9");
  assert.equal(info.createdTime,"2026-11-01T10:00:00Z");
  assert.equal(info.modifiedTime,"2026-12-01T10:00:00Z");
  assert.doesNotMatch(JSON.stringify(info),/private|lastModifyingUser/);
  assert.throws(()=>snapshot(found.get("test"),stat,"changed"));
  assert.equal(snapshot(null,stat,"other",{sha:"hash",drive:info}).createdTime,undefined);
  await assert.rejects(fetchMetadata("sample","mock",async()=>Response.json({incompleteSearch:true,files:[]})));
});

test("desktop publishing keeps Notion properties and Markdown unchanged",t=>{
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"gd-md-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir = path.join(root,"test-drive");
  const sys = path.join(dir,".index");
  fs.mkdirSync(sys,{recursive:true});
  fs.writeFileSync(path.join(sys,"config.json"),'{"refreshMinutes":0,"wiki":{"home":"doc"}}');
  fs.writeFileSync(dir+":user.drive.id","sample");
  const file = path.join(dir,"test.md");
  const text = "---\nnotion-id: old-doc\n생성일: 2021-01-09\ndrive: legacy\n---\n# Hello";
  fs.writeFileSync(file,text);
  fs.writeFileSync(file+":user.drive.id","doc");
  const run = () => JSON.parse(execFileSync(process.execPath,
    [require.resolve("../publisher/build.cjs"),"--drive",dir,"--publish"],
    {env:{...process.env,LOCALAPPDATA:root,GD_DRIVE_METADATA_TOKEN:""},encoding:"utf8"}));
  assert.equal(run().written,true);
  const [doc] = JSON.parse(fs.readFileSync(path.join(sys,"index.json"),"utf8")).documents;
  assert.equal(doc.properties["notion-id"],"old-doc");
  assert.equal(doc.properties["생성일"],"2021-01-09");
  assert.equal(doc.properties.drive,"legacy");
  assert.equal(doc.drive.size,String(Buffer.byteLength(text)));
  assert.equal(doc.drive.syncedModifiedTime,undefined);
  assert.equal(doc.stamp,undefined);
  const [local]=JSON.parse(fs.readFileSync(path.join(root,"GDWiki","sample.json"))).documents;
  assert.ok(local.drive.syncedModifiedTime && local.stamp);
  assert.equal(doc.drive.createdTime,undefined);
  assert.equal(run().written,false);
  assert.equal(fs.readFileSync(file,"utf8"),text);
});
