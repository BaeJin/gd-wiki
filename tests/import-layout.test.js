const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const context = {ObsidianImporter:{},document:{getElementById:()=>({})}};
vm.runInNewContext(fs.readFileSync(require.resolve("../importer/import.js"),"utf8"),context);

const absent = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const known = "a".repeat(32);
function resolver(){
  const page={title:"상위 문서",path:"Team/상위 문서.html",parentIds:[]};
  const info={idsToFileInfo:{[known]:page},getPathForFile:f=>f.path.slice(0,f.path.lastIndexOf("/")+1)};
  context.archiveLayout(info,"sample.zip","");
  return (path,parentIds=[])=>info.getPathForFile({path:path+"/doc.html",parentIds});
}
test("skip only missing bare IDs while preserving team and ordinary folders",()=>{
  const path=resolver();
  assert.equal(path("Team A/"+absent+"/설명회/일정 DB"),"Team A/설명회/일정 DB/");
  assert.equal(path("개인 페이지 & 공유된 페이지/"+absent+"/A/"+absent+"/B"),"A/B/");
  assert.equal(path(absent),"");
  assert.equal(path("Team/"+absent+"/제목 "+absent+"/Notes"),"Team/제목/Notes/");
  assert.equal(path("Team/"+absent+"-other"),"Team/"+absent+"-other/");
});
test("retain known ID ancestors and keep nested wrapper names",()=>{
  const path=resolver();
  assert.equal(path("Team/"+known.toUpperCase()+"/가이드/"+absent+"/A",[known,absent]),"Team/상위 문서/가이드/A/");
  assert.equal(path("Team/개인 페이지 & 공유된 페이지/"+absent+"/B"),"Team/개인 페이지 & 공유된 페이지/B/");
  assert.equal(path("개인 페이지 & 공유된 페이지/Team-Ops/업무 백로그"),"Team-Ops/업무 백로그/");
});

test("shared attachments use the shallowest referencing directory, then Korean path order",()=>{
  const pages = {};
  const add = (folder,refs) => {
    const path=folder+"doc.html";
    pages[path]={path,parentIds:[],assetRefs:refs};
  };
  add("나/",["../images/common.png","../images/top.png","a.png"]);
  add("가/하위/",["../../images/common.png","../../images/top.png"]);
  add("가/",["../images/common.png","a.png"]);
  add("",["images/top.png"]);
  const assets={};
  for(const path of ["images/common.png","images/top.png","나/a.png","가/a.png","misc/file.zip"])
    assets[path]={path,parentIds:[]};
  const info={idsToFileInfo:pages,pathsToAttachmentInfo:assets,
    getPathForFile:f=>f.path.slice(0,f.path.lastIndexOf("/")+1)};
  const stats=context.archiveLayout(info);
  assert.equal(stats.shared,2);
  assert.equal(stats.unlinked,1);
  for(const [key,folder] of Object.entries({"images/common.png":"가/","images/top.png":"","나/a.png":"나/","가/a.png":"가/","misc/file.zip":"misc/"}))
    assert.equal(info.getPathForFile(assets[key]),folder);
  const target={targetParentFolder:"가/",nameWithExtension:"common.png"};
  assert.equal(info.assetLink("나/doc.html",target),"../가/common.png");
  assert.equal(info.assetLink("가/doc.html",target),"./common.png");
  assert.equal(info.resolveAsset("가/doc.html","https://example.org/a.png"),undefined);
});

test("allow direct output alongside existing files but reject overlapping paths before writing",async()=>{
  const directory=entries=>({kind:"directory",entries:()=>entries});
  const root=directory([["existing.md",{kind:"file"}],["Team",directory([["chart.png",{kind:"file"}]])]]);
  const info={getPathForFile:page=>page.folder,idsToFileInfo:{one:{folder:"",title:"Team"}},pathsToAttachmentInfo:{}};
  await context.checkOutput(root,info);
  info.pathsToAttachmentInfo.file={targetParentFolder:"Team/",nameWithExtension:"chart.png"};
  await assert.rejects(context.checkOutput(root,info),/이미/);
  delete info.pathsToAttachmentInfo.file;
  info.idsToFileInfo.one.title="Existing";
  await assert.rejects(context.checkOutput(root,info),/이미/);
  assert.throws(()=>context.outputParts("../escape"),/경로/);
});
