const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process");
const {hash}=require("../shared/scan.cjs");
const home=require("../publisher/home.cjs");
const layout=require("../public/graph-layout.js");

function fixture(t,configured=true){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"gd-compact-"));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const dir=path.join(base,"mock drive");
  const file=name=>path.join(dir,name);
  const idx=file(".index/index.json"),cfg=file(".index/config.json");
  const local=path.join(base,"GDWiki","mock.json");
  fs.mkdirSync(dir);
  if(configured){
    fs.mkdirSync(file(".index"));
    fs.writeFileSync(cfg,'{"index":{"refreshMinutes":0},"wiki":{}}');
  }
  fs.writeFileSync(dir+":user.drive.id","mock");
  for (const [id,name,text] of [
    ["a","A.md","---\nnotion-id: retained\n---\n[B](https://drive.google.com/open?id=b) ![[img.png]]"],
    ["b","B.md","[[C]]"],["c","C.md","Body"],["img","img.png","image"]
  ]){
    fs.writeFileSync(file(name),text);
    fs.writeFileSync(file(name)+":user.drive.id",id);
  }
  const run=(entry,...args)=>JSON.parse(execFileSync(process.execPath,
    [require.resolve(entry),"--drive",dir,...args],
    {env:{...process.env,LOCALAPPDATA:base,GD_DRIVE_METADATA_TOKEN:"",GD_DRIVE_LINKER_TOKEN:""},
      encoding:"utf8",stdio:"pipe"}));
  const build=(...args)=>run("../publisher/build.cjs",...args);
  const link=(...args)=>run("../linker/linker.cjs",...args);
  const json=f=>JSON.parse(fs.readFileSync(f));
  return {dir,file,idx,cfg,local,build,link,json};
}

test("old and compact format 2 preserve graph, home, attachments and warm cache",t=>{
  const {idx,cfg,local,build,link,json}=fixture(t);
  const first=build("--publish");
  assert.equal(first.home.id,"a");
  assert.equal(first.home.reachable,3);
  const data=json(idx),a=data.documents[0],saved=json(local);
  assert.equal(a.properties["notion-id"],"retained");
  assert.deepEqual(a.bindings,[["img.png","img"]]);
  assert.deepEqual(data.documents[1].bindings,[["C","c"]]);
  assert.equal(saved.documents[0].bindings.length,2);
  assert.ok(saved.documents[0].stamp);
  assert.doesNotMatch(fs.readFileSync(idx,"utf8"),/[\r\n]|"stamp"|"syncedModifiedTime"|"invalid"/);
  assert.equal(hash(JSON.stringify(data.documents)),data.fingerprint);
  assert.equal(build("--publish").written,false);
  assert.equal(build().parsed,0);
  assert.equal(link().active,1);
  assert.equal(link("--convert").links,1);
  const graph=docs=>layout.clustered(docs.map(d=>d.id),docs.flatMap(d=>d.bindings.map(([,id])=>[d.id,id])));
  const original=graph(saved.documents);
  fs.unlinkSync(local);
  fs.writeFileSync(cfg,'{"refreshMinutes":0}');
  assert.equal(build("--publish").home.id,"a");
  assert.deepEqual(graph(json(local).documents),original);
  const old={...data,documents:saved.documents,fingerprint:hash(JSON.stringify(saved.documents))};
  fs.writeFileSync(idx,JSON.stringify(old,null,2));
  fs.unlinkSync(local);
  assert.equal(build("--publish").written,true);
  assert.deepEqual(home(json(local).documents),home(old.documents));
  assert.deepEqual(graph(json(local).documents),original);
  assert.deepEqual(json(idx).documents,data.documents);
});

test("rebuild is explicit, preview is read only, wrong drives and bad scope stay blocked",t=>{
  const {idx,cfg,build,json,link}=fixture(t);
  fs.writeFileSync(idx,"{");
  assert.throws(()=>build("--publish"),/Invalid index/);
  assert.throws(()=>build("--verify"),/Invalid index/);
  assert.match(link("--check").warning,/기존 색인/);
  assert.throws(()=>link("--convert"),/Invalid index/);
  assert.equal(build("--rebuild").written,false);
  assert.equal(fs.readFileSync(idx,"utf8"),"{");
  assert.equal(build("--rebuild","--publish").parsed,3);
  assert.equal(json(idx).driveId,"mock");
  fs.writeFileSync(idx,'{"driveId":"other","documents":[]}');
  assert.throws(()=>build("--rebuild","--publish"),/Wrong drive/);
  assert.equal(json(idx).driveId,"other");
  fs.writeFileSync(idx,"{");
  fs.writeFileSync(cfg,'{"index":{"refreshMinutes":-1}}');
  assert.throws(()=>build("--rebuild","--publish"),/config/);
  assert.equal(fs.readFileSync(idx,"utf8"),"{");
});

test("default CLI checks an unconfigured drive without creating files or running a conversion",t=>{
  const {dir,link,file}=fixture(t,false);
  const before=fs.readdirSync(dir);
  assert.equal(link().active,1);
  assert.equal(link("--check").written,0);
  assert.throws(()=>link("--convert"),/ENOENT/);
  assert.throws(()=>link("--check","--apply"));
  assert.deepEqual(fs.readdirSync(dir),before);
  fs.mkdirSync(file(".index"));
  assert.throws(()=>link("--check"),/ENOENT/);
});
