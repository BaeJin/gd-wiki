// Deterministic layout shared by the Drive publisher and the browser worker.
function graphLayout(ids, links) {
  const neighbors = new Map(ids.map(id => [id, new Set()]));
  for (const [a,b] of links) {
    if (a === b || !neighbors.has(a) || !neighbors.has(b)) continue;
    neighbors.get(a).add(b);
    neighbors.get(b).add(a);
  }
  const ordered = [...ids].sort((a,b) => neighbors.get(b).size-neighbors.get(a).size ||
    (a < b ? -1 : a > b ? 1 : 0));
  const points = new Map(), isolated = [], nodes = [];
  const spiral = 2.399963229728653;
  // Place hubs first, then seed each neighbor close to its most connected parent.
  for (const id of ordered) {
    const adjacent = neighbors.get(id);
    if (!adjacent.size) { isolated.push(id); continue; }
    let parent;
    for (const key of adjacent) {
      const p = points.get(key);
      if (p && (!parent || p.degree > parent.degree)) parent = p;
    }
    const i = nodes.length, angle = i*spiral;
    const r = parent ? 30+12*Math.sqrt(parent.children++) : 23*Math.sqrt(i);
    const node = {id, degree:adjacent.size, children:0, dx:0, dy:0,
      x:(parent?.x || 0)+r*Math.cos(angle), y:(parent?.y || 0)+r*Math.sin(angle)};
    nodes.push(node);
    points.set(id,node);
  }
  const edges = [];
  for (const a of nodes) for (const id of neighbors.get(a.id)) {
    if (a.id < id) {
      const b=points.get(id);
      edges.push([a,b,40+9*Math.sqrt(a.degree+b.degree)]);
    }
  }
  // Local repulsion uses spatial buckets instead of visiting every pair.
  const cell=82;
  for (let step=0;step<90 && nodes.length;step++) {
    const buckets=new Map(), limit=16*(1-step/90)+0.6;
    for (const n of nodes) {
      n.dx=-n.x*0.003; n.dy=-n.y*0.003;
      const cx=Math.floor(n.x/cell), cy=Math.floor(n.y/cell);
      for (let x=cx-1;x<=cx+1;x++) for(let y=cy-1;y<=cy+1;y++) {
        const group=buckets.get(x*100000+y);
        if (!group) continue;
        for (const m of group) {
          const dx=n.x-m.x, dy=n.y-m.y, d2=dx*dx+dy*dy;
          if (d2>=cell*cell) continue;
          const d=Math.sqrt(d2)||0.01;
          const push=(1-d/cell)*145/Math.max(d2,1);
          n.dx+=dx*push; n.dy+=dy*push;
          m.dx-=dx*push; m.dy-=dy*push;
        }
      }
      const key=cx*100000+cy;
      if(!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(n);
    }
    for (const [a,b,length] of edges) {
      const dx=b.x-a.x, dy=b.y-a.y, dist=Math.sqrt(dx*dx+dy*dy)||1;
      const pull=(1-length/dist)*0.095;
      a.dx+=dx*pull; a.dy+=dy*pull;
      b.dx-=dx*pull; b.dy-=dy*pull;
    }
    for (const n of nodes) {
      const v=Math.sqrt(n.dx*n.dx+n.dy*n.dy)||1;
      const scale=Math.min(limit/v,0.9/Math.sqrt(n.degree));
      n.x+=n.dx*scale; n.y+=n.dy*scale;
    }
  }
  let radius=0;
  const positions=new Map();
  for (const n of nodes) {
    radius=Math.max(radius,Math.hypot(n.x,n.y));
    positions.set(n.id,[Math.round(n.x*1.45),Math.round(n.y)]);
  }
  // Keep unlinked documents separate without a long tail that shrinks the map.
  for(let i=0;i<isolated.length;i++) {
    const angle=i*spiral, r=Math.sqrt((radius+55)**2+i*260);
    positions.set(isolated[i],[Math.round(r*1.45*Math.cos(angle)),Math.round(r*Math.sin(angle))]);
  }
  return ids.map(id=>positions.get(id));
}
// Local modularity optimization on the undirected document graph.
// A reciprocal link counts once. Ties are resolved by stable file ID.
function communities(ids,links) {
  const adjacent=new Map(ids.map(id=>[id,new Set()]));
  for(const [a,b] of links){
    if(a===b || !adjacent.has(a) || !adjacent.has(b))continue;
    adjacent.get(a).add(b);adjacent.get(b).add(a);
  }
  const degree=id=>adjacent.get(id).size;
  const ordered=[...ids].sort((a,b)=>degree(b)-degree(a)||(a<b?-1:a>b?1:0));
  const group=new Map(),volume=new Map();
  let total=0;
  for(const id of ordered){
    group.set(id,id);volume.set(id,degree(id));total+=degree(id);
  }
  for(let pass=0;pass<20;pass++){
    let changed=false;
    for(const id of ordered){
      const d=degree(id);
      if(!d)break;
      const own=group.get(id),counts=new Map();
      for(const other of adjacent.get(id)){
        const key=group.get(other);
        counts.set(key,(counts.get(key)||0)+1);
      }
      volume.set(own,volume.get(own)-d);
      const score=key=>(counts.get(key)||0)-d*volume.get(key)/total;
      let best=own, value=score(own);
      for(const key of counts.keys()){
        const gain=score(key);
        if(gain>value || (gain===value && best!==own && key<best)){
          best=key;value=gain;
        }
      }
      if(best!==own){changed=true;group.set(id,best)}
      volume.set(best,volume.get(best)+d);
    }
    if(!changed)break;
  }
  const members=new Map(),isolated=[];
  for(const id of ordered){
    if(!degree(id)){isolated.push(id);continue}
    const key=group.get(id);
    if(!members.has(key))members.set(key,[]);
    members.get(key).push(id);
  }
  return {adjacent,isolated,sets:[...members.values()].sort((a,b)=>b.length-a.length)};
}
// Place communities first, then distribute members around their local hubs.
function clusterLayout(ids,links) {
  const {adjacent,sets,isolated}=communities(ids,links);
  const owners=new Map(),points=new Map(),spiral=2.399963229728653;
  const packs=sets.map((members,i)=>{
    const r=16*Math.sqrt(members.length)+13, angle=spiral*i;
    const p={i,members,r,x:Math.cos(angle)*90*Math.sqrt(i),y:Math.sin(angle)*90*Math.sqrt(i),to:new Map()};
    for(const id of members)owners.set(id,p);
    return p;
  });
  const active=packs.slice(0,400);
  for(const a of active)for(const id of a.members)for(const other of adjacent.get(id)){
    const b=owners.get(other);
    if(b.i>a.i && b.i<active.length)a.to.set(b,(a.to.get(b)||0)+1);
  }
  // Relax the weighted links, reserving enough space for the member disks.
  for(let step=0;step<125 && active.length>1;step++){
    const cool=Math.max(0,1-step/105);
    for(const a of active){
      a.x*=1-0.013*cool;a.y*=1-0.013*cool;
      for(const [b,count] of a.to){
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
        const f=Math.max(0,1-(a.r+b.r+52)/d)*0.028*Math.log2(1+count)*cool;
        a.x+=dx*f;a.y+=dy*f;b.x-=dx*f;b.y-=dy*f;
      }
    }
    for(const a of active)for(let j=0;j<a.i;j++){
      const b=active[j], dx=b.x-a.x,dy=b.y-a.y, gap=a.r+b.r+18;
      if(dx*dx+dy*dy>=gap*gap)continue;
      const d=Math.hypot(dx,dy)||0.001, f=(gap/d-1)*0.87;
      const w=b.r/(a.r+b.r);
      a.x-=dx*f*w;a.y-=dy*f*w;b.x+=dx*f*(1-w);b.y+=dy*f*(1-w);
    }
  }
  let radius=0;
  for(const p of active)radius=Math.max(radius,Math.hypot(p.x,p.y)+p.r);
  // Bound pairwise work even for thousands of disconnected components.
  for(let i=active.length;i<packs.length;i++){
    const p=packs[i], k=i-active.length, size=packs[active.length].r+12;
    const r=Math.sqrt((radius+size)**2+k*size*size*2);
    p.x=Math.cos(k*spiral)*r;p.y=Math.sin(k*spiral)*r;
  }
  for(const p of packs){
    radius=Math.max(radius,Math.hypot(p.x,p.y)+p.r);
    p.members.forEach((id,i)=>{
      const r=16*Math.sqrt(i),a=(i+p.i)*spiral;
      points.set(id,[Math.round((p.x+r*Math.cos(a))*1.76),Math.round(p.y+r*Math.sin(a))]);
    });
  }
  isolated.forEach((id,i)=>{
    const r=Math.sqrt((radius+30)**2+i*115);
    points.set(id,[Math.round(1.76*r*Math.cos(i*spiral)),Math.round(r*Math.sin(i*spiral))]);
  });
  return {points:ids.map(id=>points.get(id)),clusters:ids.map(id=>owners.get(id)?.i??-1)};
}
graphLayout.clustered=clusterLayout;
if (typeof module !== "undefined") module.exports=graphLayout;
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope)
  self.onmessage=({data})=>self.postMessage((data.clustered?clusterLayout:graphLayout)(data.ids,data.links));
