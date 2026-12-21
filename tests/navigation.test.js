const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync(require.resolve("../public/app.js"), "utf8");
function tree(...paths) { return navigation(paths,null); }
function navigation(paths,info) {
  const entries = paths.map((path,id)=>({path,id}));
  return vm.runInNewContext(source.match(/^const tidy = .*$/m)[0] + "\n" +
    source.match(/^const isMD = .*$/m)[0] + "\n" +
    source.slice(source.indexOf("function buildTree()"),source.indexOf("function registerRow")) +
    "buildTree()",{entries,info,mode:info?"cloud":"demo",makeRelations:require("../public/relations.js"),LegacyNames:require("../public/legacy-names.js")}).children;
}
test("exact sibling names share a navigation row in either order",()=>{
  for(const paths of [["안내.MD","안내/하위.md"],["안내/하위.md","안내.MD"]]){
    const rows=tree(...paths,"기타/안내.md");
    assert.equal(rows.get("안내").page.path,"안내.MD");
    assert.equal(rows.get("안내").children.size,1);
    assert.equal(rows.size,2);
  }
});
test("legacy Notion pairs share a row without changing the Drive path",()=>{
  for(const folder of ["[Team] 안내","team 안내","Team- 안내","Team  안내","Team 안내".normalize("NFD")]){
    const rows=tree("Team 안내.md",folder+"/하위.md");
    assert.equal(rows.size,1);
    assert.equal(rows.get(folder).page.path,"Team 안내.md");
  }
});
test("ambiguous legacy names stay separate and exact matches win",()=>{
  const rows=tree("Team 안내.md","[Team] 안내.md","Team- 안내/하위.md");
  assert.equal(rows.size,3);
  assert.equal(rows.get("Team- 안내").page,undefined);
  const exact=tree("Team 안내.md","[Team] 안내.md","Team 안내/하위.md");
  assert.equal(exact.get("Team 안내").page.path,"Team 안내.md");
  assert.equal(exact.size,2);
});
test("duplicate documents stay accessible without claiming the folder",()=>{
  const rows=tree("A.md","A/a.md","A.md","A.MD");
  assert.equal(rows.get("A").page,undefined);
  assert.deepEqual([...rows.values()].filter(n=>n.page).map(n=>n.page.id),[0,2,3]);
});

test("empty folders follow Drive visibility and skip attachment-only directories",()=>{
  const folders=new Map(["wiki","wiki/empty","wiki/files","wiki/private","outside"].map(path=>[path,{id:path}]));
  const rows=[{parents:["wiki"]},{parents:["wiki/files"]}];
  const configData={refreshMinutes:0,includePaths:["wiki"],excludePaths:["wiki/private"]};
  const roots=navigation([],{folders,rows,configData});
  assert.deepEqual([...roots.keys()],["wiki"]);
  assert.deepEqual([...roots.get("wiki").children.keys()],["wiki/empty"]);
  assert.equal(roots.get("wiki").children.get("wiki/empty").emptyFolder,true);
});
