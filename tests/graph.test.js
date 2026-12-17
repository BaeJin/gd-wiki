const test=require("node:test");
const assert=require("node:assert/strict");
const layout=require("../public/graph-layout.js");

test("graph coordinates are deterministic and omit self, duplicate and non-document links",()=>{
  const ids=["home","page","child","isolated"];
  const edges=[["home","page"],["page","child"]];
  const points=layout(ids,edges);
  assert.deepEqual(points,layout(ids,[...edges,["home","page"],["home","home"],["home","asset"],["!unavailable","page"]]));
  assert.equal(new Set(points.map(String)).size,4);
  assert.ok(points.flat().every(Number.isFinite));
  assert.deepEqual(layout([],[]),[]);
  assert.equal(layout(["a"],[]).length,1);
});
test("connected clusters are closer than unlinked documents",()=>{
  const [a,b,c]=layout(["a","b","orphan"],[["a","b"]]);
  const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  assert.ok(distance(a,b)<distance(a,c));
});

const vm=require("node:vm");
const graphMotion=vm.runInNewContext(require("node:fs").readFileSync(
  require.resolve("../public/graph.js"),"utf8")+"\ngraphMotion");
function chain(){
  return Array.from({length:4},(_,i)=>({id:String(i),x:i*60,y:0,r:5,
    adj:new Set([String(i-1),String(i+1)])}));
}
test("drag moves neighbors with falloff, leaves distant nodes fixed and settles",()=>{
  const nodes=chain(), drag=graphMotion(nodes,nodes[0]);
  drag.move(0,100);
  for(let i=0;i<45;i++)drag.step();
  assert.equal(nodes[0].y,100);
  assert.ok(nodes[1].y>nodes[2].y && nodes[2].y>0);
  assert.equal(nodes[3].y,0);
  drag.release();
  let frames=0;
  while(drag.step())assert.ok(++frames<72);
  assert.ok(nodes[0].y>50 && nodes[0].y<100);
  const saved=nodes.map(n=>n.y);
  assert.equal(drag.step(),false);
  assert.deepEqual(nodes.map(n=>n.y),saved);
});
test("overlapping and isolated nodes stay finite and never change saved coordinates",()=>{
  const nodes=chain();
  nodes[3].adj.clear();
  nodes[3].position=Object.freeze([180,0]);
  const drag=graphMotion(nodes,nodes[3]);
  drag.move(0,0);
  drag.step();
  drag.release();
  for(let i=0;i<80;i++)drag.step();
  assert.ok(nodes[3].x>0 && Number.isFinite(nodes[3].x));
  assert.deepEqual(nodes[3].position,[180,0]);
  assert.equal(nodes[0].x,0);
});

test("overview groups linked communities, ignoring reciprocal, unavailable and self links",()=>{
  const ids=["a","b","c","d","e","f","alone"];
  const links=[["a","b"],["b","c"],["a","c"],["d","e"],["e","f"],["d","f"],["c","d"]];
  const result=layout.clustered(ids,links);
  const {points,clusters}=result;
  assert.equal(clusters[0],clusters[2]);
  assert.equal(clusters[3],clusters[5]);
  assert.notEqual(clusters[2],clusters[3]);
  assert.equal(clusters[6],-1);
  assert.equal(new Set(points.map(String)).size,ids.length);
  const distance=(i,j)=>Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1]);
  assert.ok(distance(0,2)<distance(2,3));
  assert.deepEqual(layout.clustered(ids,[...links,["c","a"],["a","a"],["b","missing"]]),result);
  const reversed=layout.clustered([...ids].reverse(),[...links].reverse());
  assert.deepEqual(reversed.points.reverse(),points);
  assert.deepEqual(reversed.clusters.reverse(),clusters);
});
test("overview retains all visible documents even when no links are available",()=>{
  assert.deepEqual(layout.clustered([],[]),{points:[],clusters:[]});
  const data=layout.clustered(["x","y"],[]);
  assert.deepEqual(data.clusters,[-1,-1]);
  assert.notDeepEqual(...data.points);
});
