// Current-document repair. No dependency on the relationship index.
const LinkRepair = (() => {
  const el = name => document.getElementById("repair"+name);
  const dialog=el("Dialog"), query=el("Query"), apply=el("Apply"), notice=el("Notice");
  const results=el("Results"), snippet=el("Snippet");
  let active=null;
  const alive=s=>active===s && dialog.open && s.doc.id===current?.id && project===s.drive && mode==="cloud";
  const title=d=>d.path.split("/").pop().replace(/\.md$/i,"");
  const normal=s=>tidy(s).replace(/\s+/g," ").trim();
  function bind(node,addr,ordinal,id) {
    node.classList.add("repair-link");
    if (wikiRelations.driveId(addr)) {
      node.href=addr;
      node.target="_blank";
      node.rel="noopener noreferrer";
    } else node.href="#";
    node.title="연결 확인 및 다른 문서 찾기";
    node.setAttribute("aria-haspopup","dialog");
    node.setAttribute("aria-label",(node.textContent||addr)+" · 연결 확인");
    node.onclick=event=>{
      if ((event.ctrlKey || event.metaKey) && wikiRelations.driveId(addr)) return;
      event.preventDefault();
      open(node,addr,ordinal,id);
    };
  }

  // Probe the actual renderer so repeated URLs, code examples and YAML cannot
  // shift the selected occurrence. Never serialize the full document from HTML.
  function locate(s) {
    const front=s.body.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0]||"";
    const body=s.body.slice(front.length);
    const anchors=text=>{
      const template=document.createElement("template");
      template.innerHTML=md.render(text);
      return [...template.content.querySelectorAll("a")];
    };
    const address=a=>a?.getAttribute("data-local")??a?.getAttribute("href");
    const original=anchors(body);
    if (address(original[s.ordinal])!==s.addr) return null;
    const marker="gd"+crypto.randomUUID().replaceAll("-",""), offsets=new Map();
    const probe=body.replace(/\]\(([^()\s<>]+)\)|!?\[\[([^\]\r\n]+)\]\]/g,(all,url,wiki,at)=>{
      const key=marker+offsets.size;
      if (url) {
        const fake=wikiRelations.driveUrl(key);
        offsets.set(fake,{at:at+2,length:url.length});
        return "]("+fake+")";
      }
      if (all.startsWith("!")) return all;
      offsets.set(key,{at,length:all.length,wiki:true});
      return "[["+key+"]]";
    });
    const match=offsets.get(address(anchors(probe)[s.ordinal]));
    if (!match) return null;
    return id=>{
      const url=wikiRelations.driveUrl(id);
      const label=s.label.replace(/[\\\x60*_\[\]<>~!|]/g,"\\$&");
      const content=body.slice(0,match.at)+(match.wiki?"["+label+"]("+url+")":url)+body.slice(match.at+match.length);
      const after=anchors(content);
      if (after.length!==original.length || after.some((a,i)=>
          address(a)!==(i===s.ordinal?url:address(original[i])) || a.textContent!==original[i].textContent))
        throw Error("이 링크만 안전하게 변경할 수 없습니다. 원문 편집기를 이용하세요.");
      return front+content;
    };
  }

  async function lookup(id) {
    if (!id || !/^[\w-]+$/.test(id)) return "legacy";
    try {
      const data=await Drive.meta(id);
      if (data.trashed) return "trash";
      return data.capabilities?.canDownload===true ? "available" : "restricted";
    } catch(err) {
      if (err.status===404) return "unknown";
      if (err.status===403) return "restricted";
      throw err;
    }
  }
  async function inventory(s) {
    const delta=await Drive.refresh(s.drive,{rows:info.rows,cursor});
    return Drive.wiki(s.drive,delta.rows,info);
  }
  const readable=d=>isMD(d) && d.capabilities?.canDownload===true;
  function select(s,d) {
    s.pick=d;
    el("Selection").hidden=!d;
    el("Path").textContent=d?.path||"";
    snippet.hidden=true;
    snippet.textContent="";
    el("Preview").textContent="미리보기";
    apply.disabled=!d || !s.writable;
    for (const button of results.children)
      button.setAttribute("aria-pressed",String(button.dataset.id===d?.id));
  }
  function showResults(s) {
    const q=normal(query.value), hint=normal(s.label.replace(/\.md$/i,""));
    const rank=d=>{
      const name=normal(title(d));
      if (q && !normal(d.path).includes(q)) return 0;
      const key=q||hint;
      return name===key ? 4 : name.startsWith(key) ? 3 : name.includes(key) ? 2 : q ? 1 : 0;
    };
    const found=s.docs.map(d=>({d,score:rank(d)})).filter(x=>x.score)
      .sort((a,b)=>b.score-a.score || collator.compare(a.d.path,b.d.path));
    results.replaceChildren();
    el("Caption").textContent=found.length ? (q?"검색 결과":"표시 문구와 비슷한 문서")+" · "+found.length+
      (found.length>40?" (상위 40개)":"") : q?"결과가 없습니다. 다른 이름으로 검색해 보세요.":"추천 문서가 없습니다. 직접 검색해 보세요.";
    for (const {d,score} of found.slice(0,40)) {
      const row=document.createElement("button"), name=document.createElement("strong"), path=document.createElement("span");
      row.dataset.id=d.id;
      row.setAttribute("aria-pressed","false");
      name.textContent=title(d);
      path.textContent=(d.path.includes("/") ? d.path.slice(0,d.path.lastIndexOf("/")) : "공유 드라이브 최상단")+
        (d.modifiedTime?" · "+new Date(d.modifiedTime).toLocaleDateString("ko-KR")+" 수정":"");
      row.append(name,path);
      if (score===4 && !q) {
        const tag=document.createElement("small");
        tag.textContent="이름 일치";
        row.append(tag);
      }
      row.onclick=()=>{if (!s.saving) select(s,d);};
      results.append(row);
    }
    results.scrollTop=0;
  }
  async function open(node,addr,ordinal,id) {
    if (!current || editing || busy || active || mode!=="cloud") return;
    const s=active={doc:current,drive:project,body:base,version,ordinal,addr,id,label:node.textContent.trim()||addr};
    el("Title").textContent="문서 연결 확인";
    el("Label").textContent=s.label;
    const original=el("Original");
    original.hidden=!id || !/^[\w-]+$/.test(id);
    if(!original.hidden) original.href=wikiRelations.driveId(addr)?addr:wikiRelations.driveUrl(id);
    el("Status").textContent="Google Drive에서 원래 문서를 확인하고 있습니다…";
    el("Chooser").hidden=true;
    notice.textContent=query.value="";
    apply.hidden=true;
    select(s,null);
    dialog.showModal();
    try {
      s.state=await lookup(id);
      if (!alive(s)) return;
      if (s.state==="available" || s.state==="restricted") {
        el("Status").textContent=s.state==="available"
          ?"원본이 Drive에 있습니다. Drive에서 열거나 위키 목록을 동기화해 주세요."
          :"원본의 접근 권한을 확인하세요. 현재 연결을 유지합니다.";
        return;
      }
      const [list,source]=await Promise.all([inventory(s),Drive.meta(s.doc.id)]);
      if (!alive(s)) return;
      if (source.trashed || source.capabilities?.canDownload!==true || source.version!==s.version) {
        el("Status").textContent="현재 문서가 변경되었습니다. 문서를 다시 열어 주세요.";
        return;
      }
      s.docs=list.entries.filter(d=>readable(d) && d.id!==id && d.id!==s.doc.id);
      s.replace=locate(s);
      const editable=canEdit && source.capabilities.canEdit && source.capabilities.canModifyContent;
      s.writable=editable && !stale && !!s.replace && list.entries.some(d=>d.id===s.doc.id && readable(d));
      el("Title").textContent="연결할 문서 찾기";
      el("Status").textContent=s.state==="trash"?"원본이 휴지통에 있습니다. 복원하면 기존 링크를 유지할 수 있습니다.":
        s.state==="legacy"?"현재 드라이브에서 링크 대상을 찾지 못했습니다.":
        "원본을 찾지 못했습니다. 삭제되었거나 접근 권한이 없을 수 있습니다.";
      el("Chooser").hidden=false;
      apply.hidden=!s.writable;
      notice.textContent=s.writable?"현재 문서에서 선택한 링크 하나만 변경합니다.":
        !editable?"읽기 전용 문서입니다. 후보를 미리 볼 수 있습니다.":
        !s.replace?"이 링크 형식은 원문 편집기에서 변경해 주세요.":"문서를 다시 열어 권한과 버전을 확인해 주세요.";
      showResults(s);
      query.focus({preventScroll:true});
    } catch(err) {
      if (alive(s)) el("Status").textContent=err.message;
    }
  }
  query.oninput=()=>{
    if (!active?.docs || active.saving) return;
    select(active,null);
    showResults(active);
  };
  el("Preview").onclick=async()=>{
    const s=active,d=s?.pick;
    if (!d || s.saving) return;
    snippet.hidden=!snippet.hidden;
    el("Preview").textContent=snippet.hidden?"미리보기":"접기";
    if (snippet.hidden) return;
    snippet.textContent="문서를 읽는 중…";
    try {
      const data=await Drive.read(d.id);
      if (alive(s) && s.pick===d) {
        const body=data.body.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,"");
        const template=document.createElement("template");
        template.innerHTML=md.render(body.slice(0,1500));
        snippet.textContent=template.content.textContent.trim()+(body.length>1500?"…":"") || "표시할 텍스트가 없습니다.";
      }
    } catch(err) {
      if (alive(s) && s.pick===d) {snippet.textContent=err.message;apply.disabled=true;}
    }
  };
  apply.onclick=async()=>{
    const s=active,d=s?.pick;
    if (!d || !s.writable || s.saving || busy || !alive(s)) return;
    busy=s.saving=true;
    ++revision;
    controls();
    apply.disabled=query.disabled=el("Cancel").disabled=el("Close").disabled=true;
    notice.textContent="원본과 선택한 문서를 확인하고 있습니다…";
    try {
      const state=await lookup(s.id);
      if (state!==s.state) throw Error("원래 링크 상태가 달라졌습니다. 다시 확인해 주세요.");
      const list=await inventory(s);
      if (!list.entries.some(x=>x.id===s.doc.id && readable(x)) ||
          !list.entries.some(x=>x.id===d.id && readable(x) && x.path===d.path && x.version===d.version))
        throw Error("문서 위치나 권한이 달라졌습니다. 다시 선택해 주세요.");
      const dest=await Drive.meta(d.id);
      if (dest.trashed || dest.capabilities?.canDownload!==true || dest.version!==d.version ||
          dest.name!==d.name || dest.parents?.[0]!==d.parents?.[0])
        throw Error("선택한 문서가 변경되었습니다. 다시 확인해 주세요.");
      const raw=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await (await Drive.media(s.doc.id)).arrayBuffer());
      if (!alive(s) || editing || stale || version!==s.version || base!==s.body || raw.replace(/^\uFEFF/,"")!==s.body.replace(/^\uFEFF/,""))
        throw Object.assign(Error("현재 문서가 변경되었습니다. 다시 열어 주세요."),{status:412});
      const text=(raw.startsWith("\uFEFF") && !s.body.startsWith("\uFEFF")?"\uFEFF":"")+s.replace(d.id);
      const saved=await Drive.update(s.doc.id,s.version,text);
      if (!alive(s)) return;
      dialog.close();
      reset(current,{body:text,version:saved.version,editable:true});
      if (!resolvePath(wikiRelations.driveUrl(d.id))) setTimeout(()=>sync(false,false,true),0);
      message("‘"+s.label+"’ 링크를 "+title(d)+" 문서에 연결했습니다.");
    } catch(err) {
      if (alive(s)) {
        notice.textContent=err.status===412?"다른 변경 사항이 있어 저장하지 않았습니다. 문서를 다시 열어 주세요.":err.message;
        s.writable=false;
      }
    } finally {
      busy=s.saving=false;
      query.disabled=el("Cancel").disabled=el("Close").disabled=false;
      controls();
    }
  };
  el("Cancel").onclick=el("Close").onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(active?.saving)e.preventDefault();};
  dialog.onclose=()=>{
    active=null;
    results.replaceChildren();
    for(const key of ["Label","Path","Snippet","Notice","Status","Caption"]) el(key).textContent="";
    el("Original").removeAttribute("href");
    query.value="";
  };
  return {bind,open};
})();
