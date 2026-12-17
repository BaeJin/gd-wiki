const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
test("Drive JSON filters stale, inaccessible and out-of-scope documents",async () => {
  const data = { format:2, driveId:"drive", documents:
    ["allowed","other","outside","changed","blocked","asset"].map(id => ({
      id,sha:"same",position:id==="allowed"?[12,34]:[1,"bad"],refs:["a","b","c"],bindings:[["a","other"],["b","outside"],["c","asset"]],body:"omit",
    })) };
  const context = {driveId:"drive",dir:{id:"system"},
    settings:{id:"config"},rows:[{id:"config",parents:["system"],name:"config.json"}],index:{id:"index"},
    linkTargets:[{id:"asset",capabilities:{canDownload:true}}],entries:[
    ...["allowed","other","changed","blocked"].map(id => ({
      id,version:"7",sha256Checksum:id==="changed" ? "different":"same",
      capabilities:{canDownload:id!=="blocked"},
    })),
  ]};
  const code = fs.readFileSync(require.resolve("../public/drive.js"),"utf8");
  const drive = vm.runInNewContext(code + "\nDrive", {
    window:{wikiConfig:{readOnly:true,serverSession:true,domain:"example.com"}},
    fetch:async url => ({
      ok:true,
      json:async () => url==="/api/session" ? {access_token:"test",expires_in:3600,
        user:{email_verified:true,hd:"example.com",sub:"id"}} : {version:"4",capabilities:{canDownload:true}},
      text:async () => JSON.stringify(data),
    }),
    makeRelations:require("../public/relations.js"),AbortSignal,clearTimeout,setTimeout:()=>0, $:()=>({}),
  });
  const dir=(id,parent,name=id)=>({id,parents:[parent],name,mimeType:"application/vnd.google-apps.folder"});
  const file=(id,parent)=>({id,name:id,parents:[parent],mimeType:"text/plain",capabilities:{canDownload:true}});
  const rows=[dir("base","drive"),dir("attachments","drive","임의 폴더"),dir("system","drive",".index"),
    file("config.json","system"),file("index.json","system"),file("meeting.md","base"),
    file("private.md","drive"),file("asset.md","attachments"),file("image.png","base"),
    file("invoice.pdf","drive"),file("internal.md","system"),file("note.MD","attachments")];
  const listing=drive.assemble("drive",rows);
  assert.equal(listing.entries.map(e=>e.id).join(),"meeting.md,private.md,asset.md,note.MD");
  assert.equal(listing.linkTargets.map(e=>e.id).join(),"image.png,invoice.pdf");
  assert.equal(listing.index.id,"index.json");
  await drive.login(true);
  const result = JSON.parse(JSON.stringify(await drive.relations(context,"index")));
  assert.deepEqual(result.documents.map(row=>row.id),["allowed","other"]);
  assert.equal(result.documents[0].version,"7");
  assert.equal(result.documents[0].body,undefined);
  assert.deepEqual(result.documents[0].position,[12,34]);
  assert.equal(result.documents[1].position,undefined);
  assert.deepEqual(result.documents[0].bindings,[["a","other"],["b","!unavailable"],["c","asset"]]);
  data.driveId="different";
  await assert.rejects(drive.relations(context,"index"));
  const policy=require("../public/relations.js").policy({refreshMinutes:0,includePaths:["base"],excludePaths:["base/image.png"]});
  const scoped=drive.assemble("drive",rows,policy);
  assert.equal(scoped.entries.map(e=>e.id).join(),"meeting.md");
  assert.equal(scoped.linkTargets.length,0);
  assert.equal(scoped.settings.id,"config.json");
  await assert.rejects(drive.wiki("drive",[...rows,file("config.json","system")]));
  await assert.rejects(drive.relations(context,"other"));
  const view = (home,items=rows) => drive.assemble("drive",items,null,{homeSetting:home});
  const selected = view("meeting.md");
  assert.equal(selected.home.id,"meeting.md");
  assert.equal(selected.home.path,"base/meeting.md");
  assert.equal(selected.entries.length,listing.entries.length);
  const renamed=rows.map(row=>row.id==="base" ? {...row,name:"Renamed"} : row);
  assert.equal(view("meeting.md",renamed).home.path,"Renamed/meeting.md");
  assert.equal(view("base/meeting.md").home.id,"meeting.md");
  assert.equal(view("unknown").home,undefined);
  assert.equal(view("base/meeting.md",[...rows,{...file("meeting.md","base"),id:"copy"}]).home,undefined);
  assert.equal(view("internal.md").home,undefined);
});

test("project list uses all Drive pages, preserves distinct IDs, and supports unindexed drives", async () => {
  const calls=[];
  const drive=vm.runInNewContext(fs.readFileSync(require.resolve("../public/drive.js"),"utf8")+"\nDrive",{
    window:{wikiConfig:{readOnly:true,serverSession:true,domain:"example.com"}},
    fetch:async url=>({ok:true,json:async()=>{
      if(url==="/api/session")return {access_token:"test",expires_in:3600,
        user:{email_verified:true,hd:"example.com",sub:"id"}};
      const request=new URL(url);
      assert.equal(request.pathname,"/drive/v3/drives");
      const token=request.searchParams.get("pageToken");
      calls.push(token);
      return token ? {drives:[{name:"Design",id:"two"},{name:"Design",id:"one"}]} :
        {nextPageToken:"next",drives:[{name:"Design",id:"one"}]};
    }}),
    AbortSignal,URLSearchParams,clearTimeout,setTimeout:()=>0,$:()=>({}),
  });
  await drive.login(true);
  assert.equal((await drive.projects()).map(d=>d.id).join(","),"one,two");
  assert.deepEqual(calls,[null,"next"]);
  const result=await drive.wiki("two",[{id:"md",name:"Meeting.md",parents:["two"],mimeType:"text/markdown"}]);
  assert.equal(result.basic,true);
  assert.equal(result.entries[0].id,"md");
});

test("link choices prioritize unlinked children, draft links and backlinks by distance before truncation", () => {
  const entries = [...Array.from({length:10},(_,i)=>String(i)), "current","child","direct","back","far","sibling","blocked"]
    .map(id=>({id,path:"folder/"+id+".md",parents:[["current","sibling"].includes(id)?"root":id],
      capabilities:{canDownload:id!=="blocked"}}));
  const lookup=id=>entries.find(e=>e.id===id);
  let graph;
  const suggest=vm.runInNewContext(fs.readFileSync("public/knowledge.js","utf8")+"\nKnowledge.linkSuggestions",{
    entries,mode:"cloud",info:{},isMD:()=>true,tidy:s=>s.toLowerCase(),collator:new Intl.Collator("ko"),
    createGraphView:data=>{graph=data},$:()=>({}),wikiRelations:{extract:refs=>({refs})},
    directChildren:()=>[lookup("child"),lookup("direct")],resolveFile:lookup
  });
  for(const e of entries)graph.docs.set(e.id,e);
  graph.outgoing.set("current",new Set(["child"]));
  graph.incoming.set("current",new Set(["back","blocked"]));
  graph.outgoing.set("back",new Set(["far"]));
  const ids=q=>Array.from(suggest(lookup("current"),["direct"],q),e=>e.id);
  assert.deepEqual(ids(""),["child","back","direct","far","sibling","0","1"]);
  assert.deepEqual(ids("folder/fa"),["far"]);
  assert.deepEqual(ids("blocked"),[]);
});
