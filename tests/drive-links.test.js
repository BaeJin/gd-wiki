const test=require("node:test");
const assert=require("node:assert/strict");
const parser=require("../public/relations.js")(
  require("../public/vendor/markdown-it.js")({html:false,linkify:true}),
  require("../public/vendor/js-yaml.min.js")
);
const planner=require("../migration/drive-markdown.cjs");
const a={id:"A_123",path:"팀/회의.md"}, b={id:"B-2",path:"다른/회의.md"};
const doc={id:"doc",path:"팀/안내.md",bindings:[
  ["회의",a.id],["팀/회의",a.id],["다른/회의",b.id],["./회의.md",a.id],["없는 문서",b.id],
]};
test("Drive links keep identity across rename, move and replacement",()=>{
  const url=parser.driveUrl(a.id);
  const refs=parser.extract("[회의]("+url+") [공유](https://drive.google.com/file/d/A_123/view?usp=sharing) [[기존]]").refs;
  assert.deepEqual(refs,[url,"기존"]);
  parser.index([a,b]);
  assert.equal(parser.resolvePath(url).id,a.id);
  parser.index([{...a,path:"새 폴더/새 이름.md"},b,{...a,id:"copy"}]);
  assert.equal(parser.resolvePath(url).id,a.id);
  for(const entries of [[{...a,id:"copy"}],[{...a,capabilities:{canDownload:false}}],[{...a,linkOnly:true}]]){
    parser.index(entries);
    assert.equal(parser.resolvePath(url),null);
  }
});
test("only recognized Drive file URLs are indexed, without extra query data",()=>{
  const body=["https://drive.google.com.evil.org/open?id=A_123","https://drive.google.com/open?id=A&id=B",
    "https://drive.google.com/drive/folders/A","https://example.com/a","https://drive.google.com/open?id=A_123&resourcekey=secret"
  ].map(u=>"[링크]("+u+")").join(" ");
  assert.deepEqual(parser.extract(body).refs,[parser.driveUrl(a.id)]);
});
test("migration leaves ambiguous links, code, YAML, embeds, fragments and existing links untouched",()=>{
  const plan=planner([a,b,doc]);
  const prefix="\uFEFF---\r\ntitle: '[[팀/회의]]'\r\n---\r\n";
  const keep="[[회의]] ![[팀/회의]] [[팀/회의#문단]] [[없는 문서]] [기존](./회의.md) `[[팀/회의]]`\r\n```\r\n[[팀/회의]]\r\n```\r\n";
  const input=prefix+keep+"[[팀/회의|팀 회의]] [[다른/회의|다른 회의]]";
  const result=plan(doc,input);
  assert.equal(result.body,prefix+keep+"[팀 회의]("+parser.driveUrl(a.id)+") [다른 회의]("+parser.driveUrl(b.id)+")");
  assert.equal(plan(doc,result.body).edits.length,0);
  assert.equal(plan({...doc,bindings:[["팀/회의",b.id]]},"[[팀/회의]]").edits.length,0);
});

test("legacy wiki links resolve unique spacing variants and literal percentages",()=>{
  const guide={id:"guide",path:"홈/팀 공간-  라운지 사용가이드.md"};
  const target="팀 공간- 라운지 사용가이드";
  const other={id:"other",path:"기타/팀 공간-   라운지 사용가이드.md"};
  const refs=parser.extract("[["+target+"|가이드]] [[홈/실험\u00a010%#결과]]").refs;
  parser.index([guide,{id:"percent",path:"홈/실험 10%.md"}]);
  assert.deepEqual(refs.map(ref=>parser.resolvePath(ref)?.id),["guide","percent"]);
  parser.index([guide,other]);
  assert.equal(parser.resolvePath(target),null);
  assert.equal(parser.resolvePath("홈/"+target).id,"guide");
  parser.index([guide,other,{id:"exact",path:"별도/"+target+".md"}]);
  assert.equal(parser.resolvePath(target).id,"exact");
  parser.index([{...guide,capabilities:{canDownload:false}}]);
  assert.equal(parser.resolvePath(target),null);
  parser.index([{...guide,linkOnly:true}]);
  assert.equal(parser.resolvePath(target),null);
  parser.index([]);
  assert.equal(parser.resolvePath(target),null);
});
test("conversion requires a confirmed binding even when spacing is unique",()=>{
  const guide={id:"guide",path:"홈/목표  10%.md"};
  const source={...doc,bindings:[["목표 10%","guide"]]};
  const plan=planner([guide,doc]);
  assert.equal(plan(doc,"[[목표 10%]]").edits.length,0);
  assert.equal(plan(source,"[[목표 10%]]").body,"[목표 10%](https://drive.google.com/open?id=guide)");
  assert.equal(planner([guide,doc,{id:"other",path:"목표   10%.md"}])(source,"[[목표 10%]]").edits.length,0);
});
