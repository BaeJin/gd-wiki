const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");

function session(initial=""){
  const fields=new Map();
  function $(id){
    if(!fields.has(id))fields.set(id,{addEventListener(){}});
    return fields.get(id);
  }
  const input=$("source");
  input.value=initial;
  const ctx={$,performance,busy:false,editing:true,current:{id:"doc"},Rich:{restore(){}}};
  const history=vm.runInNewContext(fs.readFileSync("public/draft-history.js","utf8")+"\nDraftHistory",ctx);
  input.oninput=()=>{history.record();history.sync()};
  history.sync();
  return {input,ctx,history,undo:$("draftUndo"),redo:$("draftRedo"),put(value){input.value=value;input.oninput()}};
}

test("draft history retains 100 actions and invalidates redo on a new branch",()=>{
  const {input,undo,redo,put}=session();
  for(let i=0;i<110;i++)put("문서"+i+"\n🙂");
  for(let i=0;i<100;i++)undo.onclick();
  assert.equal(input.value,"문서9\n🙂");
  assert.equal(undo.disabled,true);
  redo.onclick();
  assert.equal(input.value,"문서10\n🙂");
  put("new");
  assert.equal(redo.disabled,true);
  redo.onclick();
  assert.equal(input.value,"new");
});

test("no history crosses a document switch, discard or busy state",()=>{
  const {input,ctx,history,undo,redo,put}=session("before");
  put("after");
  ctx.busy=true;
  history.sync();
  undo.onclick();
  assert.equal(input.value,"after");
  ctx.busy=false;
  ctx.editing=false;
  input.value="before";
  history.sync();
  ctx.editing=true;
  history.sync();
  assert.ok(undo.disabled && redo.disabled);
  put("other");
  ctx.current={id:"next"};
  history.sync();
  assert.ok(undo.disabled && redo.disabled);
});

test("range replacements preserve repeated text, surrogate pairs and YAML exactly",()=>{
  const values=["---\nkey: a\n---\n\n반복 반복 😀\n","---\nkey: b\n---\n\n반복 😃\n","", "반복 반복 반복", "반복","반복\n\n"];
  const {input,undo,redo,put}=session(values[0]);
  values.slice(1).forEach(put);
  for(const expected of values.slice(0,-1).reverse()){undo.onclick();assert.equal(input.value,expected)}
  for(const expected of values.slice(1)){redo.onclick();assert.equal(input.value,expected)}
});
