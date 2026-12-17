const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const link=require("../linker/linker.cjs");
const {scan,hash}=require("../publisher/build.cjs");

function fixture(t) {
  const mount=fs.mkdtempSync(path.join(os.tmpdir(),"gd-link-"));
  t.after(()=>fs.rmSync(mount,{recursive:true,force:true}));
  const file=name=>path.join(mount,name);
  const write=(name,body)=>fs.writeFileSync(file(name),body);
  fs.mkdirSync(file(".index"));
  write(".index/config.json",JSON.stringify({index:{refreshMinutes:0,excludePaths:["skip.md"]}}));
  write("home.md","\uFEFF[[회의|주간]] ![[첨부.png]] [[skip]]");
  write("회의.md","본문");
  write("skip.md","[[회의]]");
  write("첨부.png","file");
  const readId=p=>p===mount?path.basename(mount):({"home.md":"source","회의.md":"target","첨부.png":"image"})[path.basename(p)];
  const calls=[];
  const request=async(url,init)=>{
    calls.push([url,init]);
    assert.equal(init.headers.Authorization,"Bearer mock");
    if(url.includes("files?")) return Response.json({files:["home.md","회의.md","첨부.png"].map(name=>({
      id:readId(file(name)),sha256Checksum:hash(fs.readFileSync(file(name))),version:"1"
    }))});
    if(init.method==="PUT") {
      assert.equal(init.headers["If-Match"],"tag");
      assert.ok(url.includes("/upload/drive/v2/files/source?"));
      write("home.md",init.body);
      return Response.json({id:"source",version:"2"});
    }
    return Response.json({etag:"tag",version:"1"});
  };
  return {mount,write,file,readId,calls,request};
}
test("fresh drive previews, applies, and reindexes without prior publication",async t=>{
  const {mount,readId,file,calls,request}=fixture(t);
  const options={readId,request,token:"mock"};
  const preview=await link(mount,options);
  assert.equal(preview.documents,2);
  assert.equal(preview.links,1);
  assert.equal(preview.written,0);
  assert.equal(calls.length,0);
  assert.equal((await link(mount,{...options,apply:true})).written,1);
  assert.equal(fs.readFileSync(file("home.md"),"utf8"),"\uFEFF[주간](https://drive.google.com/open?id=target) ![[첨부.png]] [[skip]]");
  assert.equal(fs.readFileSync(file("skip.md"),"utf8"),"[[회의]]");
  assert.equal((await link(mount,{...options,apply:true})).links,0);
  assert.equal(calls.length,3);
  assert.deepEqual(fs.readdirSync(file(".index")),["config.json"]);
  const {documents}=await scan(mount,{readId});
  assert.ok(documents.find(d=>d.id==="source").bindings.some(([url,id])=>url.endsWith("?id=target") && id==="target"));
});
test("previous target cannot be replaced by a new file at the same path",async t=>{
  const {mount,readId,write}=fixture(t);
  write(".index/index.json",JSON.stringify({driveId:readId(mount),documents:[{id:"source",bindings:[["회의","former"]]}]}));
  assert.equal((await link(mount,{readId})).links,0);
});
for(const status of [401,403,412,"version"]) test("stop without overwrite on "+status,async t=>{
  const {mount,readId,file,request}=fixture(t);
  let attempts=0;
  const mock=async(url,init)=>{
    if(!url.includes("files?") && status==="version") return Response.json({version:"2",etag:"new"});
    if(init.method==="PUT"){ attempts++;return new Response(null,{status}); }
    return request(url,init);
  };
  await assert.rejects(link(mount,{readId,request:mock,apply:true,token:"mock"}),status==="version"?/버전 변경/:new RegExp("HTTP "+status));
  assert.equal(attempts,status==="version"?0:1);
  assert.ok(fs.readFileSync(file("home.md"),"utf8").includes("[[회의|주간]]"));
});

test("check and repair require an explicit current candidate and preserve non-link bytes",async t=>{
  const {mount,readId,write,file,request}=fixture(t);
  const url="https://drive.google.com/open?id=former",ref="[회의]("+url+")";
  const intro="\uFEFF---\r\nnote: '"+ref+"'\r\n---\r\n`"+ref+"` !"+ref+"\r\n";
  write("home.md",intro+ref+"\n[외부](https://drive.google.com/open?id=unseen)");
  write(".index/index.json",JSON.stringify({driveId:readId(mount),documents:[
    {id:"former",path:"회의.md",sha:hash("본문"),bindings:[]}
  ]}));
  const opts={readId,mode:"repair",from:"former",to:"target",token:"mock"};
  const result=await link(mount,{readId,mode:"check"});
  assert.equal(result.unavailable,2);
  assert.deepEqual(result.issues[0].candidates,[{id:"target",path:"회의.md",reason:"path+sha"}]);
  assert.deepEqual(result.issues[1].candidates,[]);
  assert.equal((await link(mount,opts)).links,1);
  await assert.rejects(link(mount,{...opts,to:"source"}),/후보/);
  await assert.rejects(link(mount,{...opts,mode:"check",apply:true}));
  for(const status of [200,403,401]) {
    const guard=(url,init)=>url.includes("/former?")?Response.json({id:"former",trashed:false},{status}):request(url,init);
    await assert.rejects(link(mount,{...opts,apply:true,request:guard}),/원본|HTTP/);
    assert.ok(fs.readFileSync(file("home.md"),"utf8").startsWith(intro+ref));
  }
  const mock=(url,init)=>url.includes("/former?")?new Response(null,{status:404}):request(url,init);
  assert.equal((await link(mount,{...opts,apply:true,request:mock})).written,1);
  assert.equal(fs.readFileSync(file("home.md"),"utf8"),intro+ref.replace("former","target")+"\n[외부](https://drive.google.com/open?id=unseen)");
  // The old ID in the image is now tracked too. Document repair leaves it intact.
  const after=await link(mount,{readId,mode:"check"});
  assert.deepEqual(after.issues.map(x=>x.id).sort(),["former","unseen"]);
});

test("opt-in attachment migration verifies Drive and preserves document links",async t=>{
  const {mount,readId,file,calls,request,write}=fixture(t);
  const options={readId,request,token:"mock",mode:"attachments"};
  const original="\uFEFF---\r\nname: ![[첨부.png]]\r\n---\r\n[[회의]] ![[첨부.png|사진]]\r\n"+'`![[첨부.png]]`\r\n![alt](./첨부.png "title")';
  write("home.md",original);
  const preview=await link(mount,options);
  assert.equal(preview.links,2,JSON.stringify(preview));
  assert.equal(calls.length,0);
  assert.equal((await link(mount,{...options,apply:true})).written,1);
  const url="https://drive.google.com/open?id=image";
  assert.equal(fs.readFileSync(file("home.md"),"utf8"),original.replace("![[첨부.png|사진]]","![사진]("+url+")").replace("./첨부.png",url));
  assert.equal((await link(mount,options)).links,0);
  const {documents}=await scan(mount,{readId});
  assert.equal(new Map(documents.find(d=>d.id==="source").bindings).get(url),"image");
});
test("attachments require exact, unique paths and unchanged pins",()=>{
  const make=require("../linker/attachments.cjs");
  const entries=[{id:"pdf",path:"a/b.pdf"},{id:"pic",path:"c.png"}];
  const doc={id:"doc",path:"a/d.md",bindings:[["b.pdf","pdf"],["../c.png","pic"]]};
  const special={id:"x",path:"a/abc_123.png"};
  assert.equal(make([special])({...doc,bindings:[["abc_123.png","x"]]},"![[abc_123.png]]").edits.length,1);
  const original="[[b.pdf|보고서]] [첨부](b.pdf) ![[../c.png]]";
  const r=make(entries)(doc,original);
  assert.equal(r.edits.length,3,JSON.stringify(r.stats));
  assert.equal(make([...entries,{id:"dup",path:"a/b.pdf"}])(doc,"[[b.pdf]]").edits.length,0);
  assert.equal(make(entries)({...doc,bindings:[["b.pdf","old"]]},"[[b.pdf]]").edits.length,0);
  assert.equal(make(entries)(doc,"\\[[b.pdf]]\n~~~\n[[b.pdf]]\n~~~\n[외부](https://example.com/b.pdf)").edits.length,0);
});

test("escaped parentheses in images inside document links preserve outer ID",()=>{
  const ref="test%20(a)/image.jpeg",url="https://drive.google.com/open?id=img";
  const plan=require("../linker/attachments.cjs")([{path:"test (a)/image.jpeg",id:"img"}]);
  const source="[![](test%20\\(a\\)/image.jpeg)제목](https://drive.google.com/open?id=note)";
  assert.equal(plan({path:"d.md",bindings:[[ref,"img"]]},source).body,
    "[![]("+url+")제목](https://drive.google.com/open?id=note)");
});
