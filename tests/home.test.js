const test = require("node:test");
const assert = require("node:assert/strict");
const select = require("../publisher/home.cjs");

function page(id, targets = [], folder = "wiki/pages/") {
  return {id, path:folder + id + ".md", bindings:targets.map(t => [t,t])};
}
function graph(count) {
  return Array.from({length:count}, (_,i) => page(String(i)));
}

test("links are directed and transitively followed, without counting duplicate links or assets", () => {
  const docs = [page("a",["b","b","photo","!unavailable"]),page("b",["c"]),page("c",["b"])];
  assert.deepEqual(select(docs),{status:"selected",id:"a",path:"wiki/pages/a.md",reachable:3,total:3});
  assert.equal(select([...docs,page("d")]).status,"insufficient");
});
test("only the shallowest Markdown pages qualify, including a single page", () => {
  assert.equal(select([]).status,"empty");
  assert.equal(select([page("one")]).id,"one");
  assert.equal(select([page("a"),page("b",["a"],"wiki/pages/a/")]).status,"insufficient");
});
test("90 percent is inclusive; a unique full match wins over partial coverage", () => {
  const docs = graph(10);
  docs[0] = page("0",docs.slice(1,9).map(d => d.id));
  assert.equal(select(docs).id,"0");
  assert.equal(select([...docs,page("10")]).status,"insufficient");
  docs[9] = page("9",["0"]);
  assert.equal(select(docs).id,"9");
  docs[0].bindings.push(["9","9"]);
  assert.equal(select(docs).status,"ambiguous");
});
test("multiple qualifying partial matches never set a home", () => {
  const docs = graph(20);
  docs[0] = page("0",docs.slice(2).map(d=>d.id));
  docs[1] = page("1",docs.slice(2,19).map(d=>d.id));
  assert.equal(select(docs).status,"ambiguous");
});
test("a manually configured ID or path is never overwritten, even if unavailable", () => {
  const docs = [page("a",["b"]),page("b")];
  for (const home of ["b","/wiki/pages/b.md"])
    assert.deepEqual(select(docs,{home}),{status:"configured",path:docs[1].path});
  assert.equal(select(docs,{home:"absent"}).status,"missing");
  assert.throws(()=>select(docs,{home:42}));
});
