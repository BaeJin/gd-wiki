// UI adapter. The original Markdown textarea remains the only draft sent to Drive.
const Rich = (()=>{
  let instance, loading, session=0, meta, last, original, styles;
  const host=$("richHost"), source=$("source"), menu=$("wikiSuggest");
  function css(){
    if(!styles)styles=new Promise((resolve,reject)=>{
      const link=document.createElement("link");
      link.rel="stylesheet";link.href="vendor/crepe.css";
      link.onload=resolve;link.onerror=()=>{styles=null;link.remove();reject(Error("style"))};
      document.head.insertBefore(link,document.querySelector('link[href="rich.css"]'));
    });
    return styles;
  }
  const modes=["rich","raw","preview"];
  function setMode(view){
    DraftHistory.boundary();
    if(view!=="preview")VideoPreview.close();
    $("panes").dataset.view=view;
    $("richPane").hidden=view!=="rich";
    source.hidden=view!=="raw";
    for(const name of modes)$(name+"Mode").setAttribute("aria-pressed",String(view===name));
    menu.hidden=true;
  }
  const urls=new Set();
  function stop(){
    session++;
    menu.hidden=true;
    loading=false;
    const previous=instance;
    instance=null;
    previous?.destroy().catch(()=>{});
    host.replaceChildren();
    for(const url of urls)URL.revokeObjectURL(url);
    urls.clear();
    setMode("raw");
  }
  function properties(text){
    // Preserve the delimiter, order, comments and unknown fields, even for unparseable YAML.
    const match=/^(\uFEFF?---\n)([\s\S]*?)(^---(?:\n|$))/m.exec(text);
    if(match && match.index===0){
      meta={start:match[1],end:match[3],prefix:match[0],yaml:match[2].replace(/\n$/,"")};
    }else meta={prefix:text.startsWith("\uFEFF")?"\uFEFF":""};
    $("yamlText").value=meta.yaml??"";
    $("yamlLabel").hidden=!meta.start;
    const dl=$("driveProps");
    dl.replaceChildren();
    const date=t=>t && new Date(t).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"});
    for(const [label,value] of [["Drive 생성일",date(current.createdTime)],["Drive 수정일",date(current.modifiedTime)],["최종 수정자",current.lastModifyingUser?.displayName]]){
      if(!value)continue;
      const dt=document.createElement("dt"),dd=document.createElement("dd");
      dt.textContent=label;dd.textContent=value;dl.append(dt,dd);
    }
    $("metaBox").hidden=!meta.start && !dl.childElementCount;
    $("metaBox").open=false;
    return text.slice(meta.prefix.length);
  }
  function write(body,event,rich){
    if(!instance)return;
    last=body;
    const yaml=$("yamlText").value;
    let prefix=meta.start && yaml!==meta.yaml ? meta.start+yaml+"\n"+meta.end : meta.prefix;
    if(meta.start && body && !prefix.endsWith("\n"))prefix+="\n";
    // GFM escapes Obsidian brackets when a paragraph is reserialized.
    const value=prefix+body.replace(/\\?!?\\?\[\\?\[([^\]\n]+?)\\?\]\\?\]/g,raw=>
      !raw.includes("\\") || original.includes(raw) ? raw : raw.replace(/\\([!\[\]])/g,"$1"));
    if(source.value!==value){
      source.value=value;
      source.oninput(event,rich);
    }
  }
  $("yamlText").oninput=event=>write(last,event);
  function restore(field,pos,offset){
    const view=$("panes").dataset.view;
    menu.hidden=true;
    if(instance){
      const body=properties(source.value);
      last=original=body;
      try{
        instance.restore(body,field==="rich"?pos:null);
        if(field==="yaml" && meta.start && view==="rich"){
          $("metaBox").open=true;
          const yaml=$("yamlText");
          yaml.focus();
          yaml.setSelectionRange(pos.start,pos.end,pos.direction);
        }
      }catch{
        stop();
        Editor.status("Markdown 원문에서 변경 내용을 확인하세요.");
      }
    }
    if($("panes").dataset.view==="raw"){
      source.focus();
      if(field==="raw")source.setSelectionRange(pos.start,pos.end,pos.direction);
      else source.setSelectionRange(offset,offset);
    }else if(view==="preview")render(source.value);
  }
  async function show(){
    if(loading || !editing || busy)return;
    if(instance)return setMode("rich");
    const id=++session;
    loading=true;busy=true;controls();
    const root=document.createElement("div");
    host.replaceChildren(root);setMode("rich");
    const body=properties(source.value);
    last=original=body;
    const timer=setTimeout(()=>{if(id===session)Editor.status("편집기를 준비하고 있습니다…")},220);
    try{
      const [adapter]=await Promise.all([import("./vendor/crepe.js"),css()]);
      const loadImage=mode==="cloud" && Drive.imageReader(project,()=>byId);
      const active=await adapter.mount(root,body,{
        child:mode==="cloud" ? ()=>makeChild() : null,
        upload:Editor.canUpload,choose:()=>$("imageFile").click(),suggest:()=>requestAnimationFrame(suggest),
        change:(value,change)=>{if(id===session)write(value,null,change)},
        image:async(img,src)=>{
          try{
            const fileId=wikiRelations.driveId(src);
            if(!fileId && /^https?:\/\//i.test(src)){img.src=src;return}
            const e=resolveFile(src);
            if(!e && !(fileId && loadImage))return;
            const blob=fileId ? await loadImage(fileId) :
              mode==="cloud"?await (await Drive.media(e.id)).blob():await e.handle.getFile();
            if(id!==session || !/^image\/(png|jpeg|gif|webp)$/i.test(blob.type))return;
            const url=URL.createObjectURL(blob);urls.add(url);img.src=url;
          }catch{img.title="이미지를 불러올 수 없습니다."}
        }
      });
      if(id!==session){await active.destroy();return}
      instance=active;Editor.status();
      if(!body)instance.focus();
    }catch(err){
      console.warn("Crepe initialization failed",err.name);
      stop();Editor.status("문서 편집기를 열 수 없어 Markdown 원문으로 전환했습니다.",true);
    }finally{
      clearTimeout(timer);busy=false;loading=false;controls();
    }
  }
  $("rawMode").onclick=()=>{
    if(busy || !editing)return;
    stop();
    source.focus({preventScroll:true});
  };
  function preview(){
    if(busy || !editing)return;
    setMode("preview");
    render(source.value);
  };
  $("previewMode").onclick=preview;
  $("richMode").onclick=show;
  function update(){
    if(!editing && (instance||loading))stop();
    for(const name of modes)$(name+"Mode").disabled=busy;
    $("yamlText").readOnly=busy;
    instance?.lock(busy);
  }
  let links=[],choice=0,query;
  function suggest(){
    if(!instance || busy || !host.contains(document.activeElement))return menu.hidden=true;
    query=instance.query();
    if(!query)return menu.hidden=true;
    links=Knowledge.linkSuggestions(current,source.value,query.q);
    if(mode==="cloud" && !stale && canEdit)links.push(null);
    if(!links.length)return menu.hidden=true;
    choice=0;
    menu.replaceChildren(...links.map((e,i)=>{
      const button=document.createElement("button");
      if(!e)button.className="new-child";
      button.textContent=!e?"＋ 하위 문서 만들기"+(query.q.trim()?" · "+query.q.trim():""):Knowledge.title(e);
      if(e)button.title=e.path;
      button.role="option";button.setAttribute("aria-selected",String(!i));
      button.onmousedown=ev=>ev.preventDefault();
      button.onclick=()=>pick(i);
      return button;
    }));
    menu.hidden=false;
    menu.scrollTop=0;
    const r=query.rect;
    menu.style.left=Math.max(5,Math.min(r.left,innerWidth-menu.offsetWidth-8))+"px";
    menu.style.top=Math.max(5,r.bottom+menu.offsetHeight+8>innerHeight?r.top-menu.offsetHeight-4:r.bottom+4)+"px";
  }
  function makeChild(range){
    const editor=instance;
    menu.hidden=true;
    return Editor.child(current,(name,url)=>editor.insertLink(name,url,range?.from,range?.to),range?.q.trim()||"");
  }
  function pick(i){
    const e=links[i];menu.hidden=true;
    if(!e)return makeChild(query);
    const name=e.path.split("/").pop().replace(/\.md$/i,"");
    if(mode==="cloud")return instance.insertLink(name,wikiRelations.driveUrl(e.id),query.from,query.to);
    const target=resolvePath(name)?.id===e.id?name:"/"+e.path;
    instance.insert("[["+target+"]]",query.from,query.to);
  }
  host.addEventListener("keydown",event=>{
    if(menu.hidden||event.isComposing)return;
    if(!["ArrowUp","ArrowDown","Enter","Escape"].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    if(event.key==="Escape")return menu.hidden=true;
    if(event.key==="Enter")return pick(choice);
    choice=(choice+(event.key==="ArrowDown"?1:-1)+links.length)%links.length;
    Array.from(menu.children).forEach((el,i)=>el.setAttribute("aria-selected",String(i===choice)));
    menu.children[choice].scrollIntoView({block:"nearest"});
  },true);
  for(const type of ["input","compositionend","click"])host.addEventListener(type,()=>requestAnimationFrame(suggest));
  document.addEventListener("pointerdown",e=>{if(!menu.contains(e.target))menu.hidden=true});
  document.addEventListener("scroll",e=>{if(e.target!==menu)menu.hidden=true},true);
  for(const type of ["paste","drop"])host.addEventListener(type,e=>{
    const files=(e.clipboardData||e.dataTransfer)?.files;
    if(!files?.length || !instance)return;
    e.preventDefault();e.stopPropagation();
    if($("imageFile").disabled || files.length!==1)return Editor.status("업로드 권한이 있는 폴더에 이미지를 한 장씩 추가하세요.",true);
    if(type==="drop")instance.move(e.clientX,e.clientY);
    uploadImage(files[0]);
  },true);
  return {restore,show,preview,update, get active(){return !!instance},insert:text=>instance.insert(text),insertImage:src=>instance.insertImage(src)};
})();
