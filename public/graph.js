// Deform only the two-hop neighborhood. Each edge resists changes to its
// original offset; the rest of the map stays anchored to its current layout.
function graphMotion(nodes, target) {
  const lookup=new Map(nodes.map(n=>[n.id,n]));
  const moving=new Map();
  function add(n,depth){
    moving.set(n,{n,depth,x:n.x,y:n.y,vx:0,vy:0,parents:[]});
  }
  add(target,0);
  for(const a of moving.values()){
    if(a.depth===2)continue;
    for(const id of a.n.adj){
      const n=lookup.get(id);
      if(!n)continue;
      if(!moving.has(n))add(n,a.depth+1);
      const b=moving.get(n);
      if(b.depth===a.depth+1)b.parents.push(a);
    }
  }
  const root=moving.get(target);
  let held=true, goalX=root.x, goalY=root.y, remaining=0;
  const fixed=new Map();
  const bucket=(x,y)=>Math.floor(x/44)*100000+Math.floor(y/44);
  function insert(grid,n){
    const key=bucket(n.x,n.y);
    if(!grid.has(key))grid.set(key,[]);
    grid.get(key).push(n);
  }
  for(const n of nodes)if(!moving.has(n))insert(fixed,n);
  function repel(a,b){
    let dx=a.n.x-b.x,dy=a.n.y-b.y;
    const min=a.n.r+b.r+4, squared=dx*dx+dy*dy;
    if(squared>=min*min)return;
    if(!squared)dx=1;
    const d=Math.sqrt(squared)||1, force=(min-d)*0.24/d;
    a.vx+=dx*force;a.vy+=dy*force;
    const other=moving.get(b);
    if(other){other.vx-=dx*force;other.vy-=dy*force}
  }
  function step(){
    if(!remaining)return false;
    const grid=new Map();
    for(const a of moving.values()){
      const n=a.n;
      let tx=goalX,ty=goalY;
      if(a.depth){
        let dx=0,dy=0;
        for(const p of a.parents){dx+=p.n.x-p.x;dy+=p.n.y-p.y}
        const weight=(a.depth===1?0.56:0.32)/a.parents.length;
        tx=a.x+dx*weight;ty=a.y+dy*weight;
      }
      a.vx+=(tx-n.x)*0.14;a.vy+=(ty-n.y)*0.14;
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        const key=bucket(n.x+i*44,n.y+j*44);
        const still=fixed.get(key), active=grid.get(key);
        if(still)for(const b of still)repel(a,b);
        if(active)for(const b of active)repel(a,b);
      }
      insert(grid,n);
    }
    let speed=0;
    for(const a of moving.values()){
      if(a===root && held){a.vx=a.vy=0;continue}
      a.n.x+=a.vx*=0.72;
      a.n.y+=a.vy*=0.72;
      speed=Math.max(speed,Math.abs(a.vx),Math.abs(a.vy));
    }
    remaining=speed<0.025?0:remaining-1;
    return remaining>0;
  }
  return {
    move(x,y){
      target.x=goalX=x;target.y=goalY=y;
      remaining=54;
    },
    release(){
      held=false;
      // Let a linked node spring slightly back toward its neighbors.
      if(moving.size>1){
        goalX+=(root.x-goalX)*0.18;
        goalY+=(root.y-goalY)*0.18;
      }
      remaining=72;
    },
    step
  };
}

// Canvas coordinates are local to the dialog. Never load document bodies here.
function createGraphView({docs,incoming,outgoing,records,title,selected,open}) {
  const dialog=$("map"), canvas=$("canvas"), ctx=canvas.getContext("2d");
  const tip=$("mapTip"), notice=$("mapNotice"), orphans=$("mapOrphans");
  const colors=["#0b9686","#6666ca","#dc8041","#337ec1","#c65782","#789834","#a067ba","#b79832"];
  const pointers=new Map();
  let nodes=[], edges=[], hover, all=false, worker, frame, width,height, scale, ox,oy, fitScale;
  let start, moved, bounds, observer, grabbed, motion, lastStep=0, portrait=false;
  function animate(now){
    if(!motion)return;
    const steps=lastStep?Math.min(3,Math.floor((now-lastStep)/16)):1;
    if(!steps){draw();return}
    lastStep=lastStep && now-lastStep<64?lastStep+16*steps:now;
    for(let i=0;i<steps;i++){
      if(motion.step())continue;
      if(!grabbed)motion=null;
      return;
    }
    draw();
  }
  function release(){
    if(grabbed && motion && moved){
      motion.release();
      lastStep=0;draw();
    }
    grabbed=null;
    canvas.style.cursor="grab";
  }
  const xy=n=>[n.x*scale+ox,n.y*scale+oy];
  const radius=n=>Math.max(n.current?6:1.05, Math.min(22,n.r*Math.pow(scale,0.82)));
  // Bundle cross-group links in the overview. Zoom or hover to trace individual edges.
  let bridges=[],clusters=[];
  function groupLinks(){
    const groups=new Map(),pairs=new Map();
    for(const n of nodes){
      if(n.cluster==null || n.cluster<0)continue;
      if(!groups.has(n.cluster))groups.set(n.cluster,{members:[],hub:n});
      const group=groups.get(n.cluster);
      group.members.push(n);
      if(n.adj.size>group.hub.adj.size)group.hub=n;
      n.group=group;
    }
    clusters=[...groups.values()].sort((a,b)=>b.members.length-a.members.length);
    clusters.slice(0,10).forEach(g=>{if(g.members.length>=5)g.hub.primary=true});
    for(const [a,b] of edges){
      if(!a.group || !b.group || a.group===b.group)continue;
      const key=Math.min(a.cluster,b.cluster)+":"+Math.max(a.cluster,b.cluster);
      if(!pairs.has(key))pairs.set(key,{a:a.group.hub,b:b.group.hub,count:0});
      pairs.get(key).count++;
    }
    bridges=[...pairs.values()];
  }
  function overviewLines(){
    // Give each sizable group its own faint boundary without obscuring links.
    for(const g of clusters){
      if(g.members.length<8)continue;
      const hub=g.hub, radius=(16*Math.sqrt(g.members.length)+8)*scale;
      const focused=hover?.group===g;
      let x=0,y=0;
      for(const n of g.members){x+=n.sx;y+=n.sy}
      x/=g.members.length;y/=g.members.length;
      ctx.beginPath();
      ctx.ellipse(x,y,radius*1.76,radius,portrait?Math.PI/2:0,0,Math.PI*2);
      ctx.globalAlpha=focused?0.115:0.048;ctx.fillStyle=hub.color;ctx.fill();
      ctx.globalAlpha=focused?0.45:0.14;ctx.strokeStyle=hub.color;ctx.lineWidth=1;ctx.stroke();
      ctx.globalAlpha=1;
    }
    ctx.save();
    ctx.lineCap="round";
    for(const {a,b,count} of bridges){
      const dx=b.sx-a.sx,dy=b.sy-a.sy;
      ctx.beginPath();ctx.moveTo(a.sx,a.sy);
      ctx.quadraticCurveTo((a.sx+b.sx)/2+dy*0.085,(a.sy+b.sy)/2-dx*0.085,b.sx,b.sy);
      const related=hover && (a.group===hover.group || b.group===hover.group);
      ctx.strokeStyle=hover?(related?"#26756ca8":"#dbe5e45e"):
        count===1?"#6b908c68":"#39777382";
      const density=bridges.length>150?0.65:1;
      ctx.lineWidth=Math.min(4,0.35+0.72*Math.log2(count+1))*density;
      ctx.stroke();
    }
    ctx.restore();
  }
  function paint(now) {
    frame=0;
    animate(now);
    ctx.clearRect(0,0,width,height);
    if(!nodes.length) return;
    const visible=new Set();
    for(const n of nodes) {
      [n.sx,n.sy]=xy(n);
      n.sr=radius(n);
      if(n.sx>=-25 && n.sx<=width+25 && n.sy>=-25 && n.sy<=height+25)visible.add(n);
    }
    const overview=all && clusters.length>1 && scale<fitScale*2.1;
    if($("clusterHint").hidden===overview)$("clusterHint").hidden=!overview;
    if(overview)overviewLines();
    function lines(highlight) {
      ctx.beginPath();
      for(const [a,b] of edges) {
        if(overview && !highlight && a.group!==b.group)continue;
        if(highlight && a!==hover && b!==hover)continue;
        ctx.moveTo(a.sx,a.sy);ctx.lineTo(b.sx,b.sy);
      }
      ctx.strokeStyle=highlight?"#398d81":hover?"#dce6e5":nodes.length>1200?"#8eb8b465":"#92b9b5ac";
      ctx.lineWidth=highlight?1.6:0.85;
      ctx.stroke();
    }
    lines(false);
    if(hover) lines(true);
    const labels=[];
    for(const n of visible) {
      const active=n===hover || n.current;
      const dim=hover && !active && !hover.adj.has(n.id) && !(overview && n.group && hover.group===n.group);
      const r=n.sr;
      if(active) {
        ctx.beginPath();ctx.arc(n.sx,n.sy,r+3,0,2*Math.PI);
        ctx.fillStyle="#fff";ctx.fill();ctx.strokeStyle="#153c38";ctx.lineWidth=2;ctx.stroke();
      }
      ctx.beginPath();ctx.arc(n.sx,n.sy,r,0,2*Math.PI);
      ctx.fillStyle=dim?"#cedbda":overview && !n.adj.size && !active?"#afbfbe":n.color;ctx.fill();
      if(r>3){ctx.lineWidth=1;ctx.strokeStyle="#fff";ctx.stroke()}
      if((!dim || (overview && n.primary)) && n!==hover && (n.current || nodes.length<=18 ||
          (hover && hover.adj.has(n.id)) || (overview ? n.primary :
            scale>1.15 || n.adj.size>=Math.max(5,nodes.length/30))))labels.push(n);
    }
    // Prioritize the current page and hubs. Reserve screen space before labeling.
    const occupied=[];
    ctx.textAlign="center";ctx.textBaseline="middle";
    for(const n of labels.reverse()) {
      if(occupied.length>=100)break;
      ctx.font=(n.current?"bold ":"")+"12px Pretendard, 'Malgun Gothic', sans-serif";
      const max=overview?(width<600?10:16):22;
      const text=(n.label.length>max?n.label.slice(0,max-1)+"…":n.label)
        +(overview && n.primary && !hover?"  ·  "+n.group.members.length:"");
      const w=ctx.measureText(text).width+10;
      const x=Math.max(w/2,Math.min(width-w/2,n.sx)), y=n.sy+n.sr+14;
      if(y>height-8 || occupied.some(b=>Math.abs(b.y-y)<23 && Math.abs(b.x-x)<(b.w+w)/2))continue;
      occupied.push({x,y,w});
      if(overview && !hover){
        ctx.fillStyle=n.current?"#123f3b":"#ffffffef";
        ctx.strokeStyle="#cddfdd";ctx.lineWidth=1;
        ctx.beginPath();ctx.roundRect(x-w/2-1,y-10,w+2,20,5);ctx.fill();ctx.stroke();
        ctx.fillStyle=n.current?"white":"#1b4742";ctx.fillText(text,x,y);
        continue;
      }
      ctx.lineWidth=4;ctx.lineJoin="round";ctx.strokeStyle="#f8fbfa";
      ctx.strokeText(text,x,y);ctx.fillStyle=n.current?"#093c36":"#203b38";ctx.fillText(text,x,y);
    }
    tip.hidden=!hover;
    if(hover){
      tip.textContent=hover.label+" · 연결 "+hover.adj.size+"개"+
        (overview && hover.group?" · 그룹 "+hover.group.members.length+"개 문서":"");
      tip.style.left=Math.max(4,Math.min(width-tip.offsetWidth-4,hover.sx-tip.offsetWidth/2))+"px";
      tip.style.top=Math.max(4,hover.sy-tip.offsetHeight-hover.sr-9)+"px";
    }
  }
  function draw(){if(!frame)frame=requestAnimationFrame(paint)}
  function fit(){
    if(!bounds)return;
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const n of nodes){
      left=Math.min(left,n.x);right=Math.max(right,n.x);
      top=Math.min(top,n.y);bottom=Math.max(bottom,n.y);
    }
    fitScale=scale=Math.min(2,Math.max(50,width-76)/Math.max(1,right-left),
      Math.max(50,height-98)/Math.max(1,bottom-top));
    ox=(width-scale*(left+right))/2;oy=(height-scale*(top+bottom))/2-8;
    hover=null;draw();
  }
  function resize(){
    width=canvas.clientWidth;height=canvas.clientHeight;
    const ratio=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    if(bounds) {
      const nextPortrait=height>width*1.15;
      if(portrait!==nextPortrait){
        for(const n of nodes)[n.x,n.y]=[n.y,n.x];
        portrait=nextPortrait;motion=null;release();pointers.clear();
      }
    }
    fit();
  }
  function zoom(factor,x=width/2,y=height/2){
    if(!bounds)return;
    const next=Math.min(10,Math.max(fitScale*0.4,scale*factor));
    ox=x-(x-ox)*next/scale;oy=y-(y-oy)*next/scale;scale=next;hover=null;draw();
  }
  function legend(groups){
    const list=$("mapLegend");list.replaceChildren();
    for(const [name,color] of [["현재 문서",null],...groups]){
      const el=document.createElement("span");el.className="map-key";el.textContent=name;
      if(color)el.style.setProperty("--dot",color);
      list.append(el);
    }
  }
  function stop(){
    worker?.terminate();worker=null;cancelAnimationFrame(frame);frame=0;
    motion=grabbed=null;lastStep=0;canvas.style.cursor="grab";
    bridges=[];clusters=[];nodes=[];edges=[];bounds=hover=start=null;pointers.clear();tip.hidden=true;
    ctx.clearRect(0,0,width||0,height||0);
  }
  function refresh(){
    if(!dialog.open)return;
    stop();
    $("whole").setAttribute("aria-pressed",String(all));
    $("near").setAttribute("aria-pressed",String(!all));
    orphans.disabled=!all;
    const current=selected();
    const near=new Set([current,...(incoming.get(current)||[]),...(outgoing.get(current)||[])]);
    const groups=new Map(), used=new Set(), lookup=new Map();
    for(const [id,d] of docs){
      const folder=d.path.includes("/")?d.path.split("/")[0]:"최상위 문서";
      if(!groups.has(folder))groups.set(folder,colors[groups.size] || "hsl("+Math.round(groups.size*137.508%360)+" 52% 44%)");
      if(!all && !near.has(id))continue;
      const adj=new Set([...(incoming.get(id)||[]),...(outgoing.get(id)||[])]);
      if(all && !orphans.checked && !adj.size)continue;
      used.add(folder);
      const n={id,adj,label:title(d),current:id===current,color:groups.get(folder),
        r:Math.min(18,2.7+Math.sqrt(adj.size)*1.26),position:records.get(id)?.position,cluster:all?records.get(id)?.cluster:undefined};
      lookup.set(id,n);nodes.push(n);
    }
    nodes.sort((a,b)=>Number(a.current)-Number(b.current)||a.adj.size-b.adj.size);
    legend([...groups].filter(([folder])=>used.has(folder)));
    for(const a of nodes)for(const id of outgoing.get(a.id)||[]){
      const b=lookup.get(id);if(b)edges.push([a,b]);
    }
    $("graphStats").textContent=nodes.length.toLocaleString()+"개 문서 · "+edges.length.toLocaleString()+"개 연결";
    function status(text){notice.hidden=!text;notice.textContent=text}
    $("clusterHint").hidden=true;
    if(!nodes.length){status("표시할 문서가 없습니다.");return}
    function place(points,groups){
      nodes.forEach((n,i)=>{[n.x,n.y]=points[i];if(groups)n.cluster=groups[i]});
      groupLinks();
      $("clusterHint").hidden=!all || clusters.length<2;
      portrait=false;
      bounds=true;
      status(records.size<docs.size?"일부 문서의 연결 정보가 없습니다.":"");
      resize();
    }
    const valid=n=>Array.isArray(n.position)&&n.position.length===2&&
      n.position.every(v=>Number.isFinite(v)&&Math.abs(v)<1e7);
    if(all && nodes.every(n=>valid(n) && Number.isSafeInteger(n.cluster))){place(nodes.map(n=>n.position));return}
    const ids=nodes.map(n=>n.id), links=edges.map(([a,b])=>[a.id,b.id]);
    const display=result=>all?place(result.points,result.clusters):place(result);
    const fallback=()=>display((all?graphLayout.clustered:graphLayout)(ids,links));
    if(ids.length<300 || !window.Worker || location.protocol==="file:"){fallback();return}
    status("문서 연결을 배치하고 있습니다…");
    try{
      const job=worker=new Worker("graph-layout.js");
      job.onmessage=({data})=>{if(worker===job){job.terminate();worker=null;display(data)}};
      job.onerror=()=>{if(worker===job){job.terminate();worker=null;fallback()}};
      job.postMessage({ids,links,clustered:all});
    }catch{fallback()}
  }
  function hit(x,y){
    let best, distance=Infinity;
    for(const n of nodes){
      const d=Math.hypot(n.sx-x,n.sy-y);
      if(d<=Math.max(7,n.sr+2) && d<distance){best=n;distance=d}
    }
    return best;
  }
  function visit(n){
    const doc=docs.get(n?.id);
    if(doc){dialog.close();open(doc)}
  }
  function point(e){
    const r=canvas.getBoundingClientRect();
    return {x:e.clientX-r.left,y:e.clientY-r.top};
  }
  canvas.onpointerdown=e=>{
    if(!bounds || e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    if(pointers.size){
      release();moved=true;hover=null;
      pointers.set(e.pointerId,point(e));draw();return;
    }
    start=point(e);pointers.set(e.pointerId,start);moved=false;
    grabbed=hit(start.x,start.y);
    if(grabbed){
      motion=null;
      start.x0=grabbed.x;start.y0=grabbed.y;
    }
  };
  canvas.onpointermove=e=>{
    const p=point(e), last=pointers.get(e.pointerId);
    if(!last){
      if(pointers.size || !bounds)return;
      const n=hit(p.x,p.y);
      if(n!==hover){hover=n;canvas.style.cursor=n?"pointer":"grab";draw()}
      return;
    }
    if(Math.hypot(p.x-start.x,p.y-start.y)>4)moved=true;
    pointers.set(e.pointerId,p);
    if(!moved)return;
    const other=[...pointers.values()].find(v=>v!==p);
    if(other){
      const d=Math.hypot(last.x-other.x,last.y-other.y);
      if(d)zoom(Math.hypot(p.x-other.x,p.y-other.y)/d,other.x,other.y);
    }else if(grabbed){
      if(!motion){motion=graphMotion(nodes,grabbed);lastStep=0}
      motion.move(start.x0+(p.x-start.x)/scale,start.y0+(p.y-start.y)/scale);
      hover=grabbed;canvas.style.cursor="grabbing";draw();
    }else{ox+=p.x-last.x;oy+=p.y-last.y;hover=null;draw()}
  };
  canvas.onpointerup=e=>{
    if(!pointers.delete(e.pointerId))return;
    const p=point(e), clicked=!moved && Math.hypot(p.x-start.x,p.y-start.y)<=4 && grabbed;
    release();
    if(clicked)visit(clicked);
    else {hover=null;draw()}
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(!pointers.delete(e.pointerId))return;
    release();moved=true;hover=null;draw();
  };
  canvas.onpointerleave=()=>{if(!pointers.size){hover=null;draw()}};
  canvas.onwheel=e=>{
    e.preventDefault();if(pointers.size)return;const p=point(e);
    zoom(Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*0.0025),p.x,p.y);
  };
  canvas.onkeydown=e=>{
    if(!bounds)return;
    if(e.key==="Enter")return visit(hover);
    if(!e.key.startsWith("Arrow"))return;
    e.preventDefault();
    const i=nodes.indexOf(hover), delta=["ArrowLeft","ArrowUp"].includes(e.key)?-1:1;
    hover=nodes[(i+delta+nodes.length)%nodes.length];
    ox=width/2-hover.x*scale;oy=height/2-hover.y*scale;draw();
  };
  $("graph").onclick=()=>{
    all=false;orphans.checked=true;dialog.showModal();
    observer=new ResizeObserver(resize);observer.observe(canvas);refresh();
  };
  $("whole").onclick=()=>{all=true;refresh()};
  $("near").onclick=()=>{all=false;refresh()};
  $("fit").onclick=fit;
  $("zoomIn").onclick=()=>zoom(1.5);
  $("zoomOut").onclick=()=>zoom(1/1.5);
  orphans.onchange=refresh;
  $("mapClose").onclick=()=>dialog.close();
  dialog.onclose=()=>{
    observer?.disconnect();stop();canvas.width=canvas.height=1;
    $("mapLegend").replaceChildren();tip.textContent="";
  };
  return {refresh};
}
