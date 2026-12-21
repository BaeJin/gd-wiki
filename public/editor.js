// Editing never owns permissions, versions, or locks. The tab only holds the open draft.
const Editor = (() => {
  let folderKey="", folderAllowed=false, checkedAt=0, pending=false;
  const parent=()=>current ? current.parents?.[0] : project;
  function status(text="",error=false){
    const box=$("writeStatus");
    box.hidden=!text;box.toggleAttribute("data-error",error);
    box.textContent=text;
  }
  function controlsForFolder(){
    const cloud=mode==="cloud" && !wikiConfig.readOnly && info && Drive.active;
    const key=cloud && parent() ? project+"/"+parent() : "";
    const verify=key && (key!==folderKey || (!pending && Date.now()-checkedAt>60000));
    if(key!==folderKey){folderAllowed=false;folderKey=key;pending=false}
    if(verify){
      pending=true;
      Drive.canCreate(parent()).catch(()=>false).then(allowed=>{
        if(key!==folderKey)return;
        folderAllowed=allowed;checkedAt=Date.now();pending=false;
        controlsForFolder();
      });
    }
    $("create").hidden=(!folderAllowed && !(cloud && current)) || editing;
    $("create").disabled=busy || syncing;
    $("deleteDoc").hidden=mode!=="cloud" || wikiConfig.readOnly || !current || editing;
    $("deleteDoc").disabled=busy || syncing || changed;
    $("undoFile").disabled=busy || syncing;
    $("compare").hidden=mode!=="cloud";
    for(const id of ["compare","reload"])$(id).disabled=busy;
    $("editState").textContent=stale?"원본 변경됨":editing && !canEdit?"수정 권한 없음":changed?"저장 전":"";
    $("imageFile").disabled=!folderAllowed || !editing || busy || !canEdit || stale;
    $("imageFile").title="이미지는 현재 폴더에 즉시 업로드됩니다. 편집을 취소해도 파일은 남습니다.";
    $("edit").title=!canEdit && !editing?"Google Drive에서 이 문서의 수정 권한을 확인하세요.":"";
  }
  function ask(dialog){
    dialog.returnValue="";
    return new Promise(resolve=>{
      dialog.addEventListener("close",()=>resolve(dialog.returnValue==="yes"),{once:true});
      dialog.showModal();
    });
  }
  // Always recheck the file when entering from a potentially cached view.
  async function start(){
    if(!current || busy || editing || !canEdit)return;
    busy=true;revision++;controls();status();
    try{
      if(mode==="cloud"){
        const latest=await Drive.read(current.id,version);
        canEdit=latest.editable;
        if(!canEdit)throw Error("Drive에서 이 문서를 편집할 수 없습니다.");
        if(!latest.unchanged)reset(current,latest);
      }
      editing=true;changed=false;stale=false;
      $("source").value=base;
      render(base);
    }catch(e){status(e.message,true)}
    finally{busy=false;controls()}
    if(editing)await Rich.show();
  }
  function showDifference(original,draft){
    const a=original.split(/\r?\n/),b=draft.split(/\r?\n/);
    let start=0,end=0;
    while(start<a.length && start<b.length && a[start]===b[start])start++;
    while(end<a.length-start && end<b.length-start && a[a.length-1-end]===b[b.length-1-end])end++;
    for(const [id,lines] of [["remoteText",a],["draftText",b]]){
      const mark=document.createElement("mark");
      mark.textContent=lines.slice(start,lines.length-end).join("\n") || (original===draft?"":" … ");
      $(id).replaceChildren(lines.slice(0,start).map(s=>s+"\n").join(""),mark,
        end?"\n"+lines.slice(-end).join("\n"):"");
    }
    $("compareDialog").showModal();
    for(const id of ["remoteText","draftText"]){
      const box=$(id);
      box.scrollTop=box.firstElementChild.offsetTop-box.offsetTop-48;
    }
  }
  $("compare").onclick=async()=>{
    if(busy || !stale || !current)return;
    busy=true;controls();
    try{
      const fresh=await Drive.read(current.id);
      showDifference(fresh.body,$("source").value);
    }catch(e){status(e.message,true)}
    finally{busy=false;controls()}
  };
  $("closeCompare").onclick=()=>$("compareDialog").close();
  $("compareDialog").onclose=()=>{
    $("remoteText").replaceChildren();$("draftText").replaceChildren();
  };
  let destination;
  $("createForm").onsubmit=e=>{
    e.preventDefault();
    const input=$("newName");
    input.setCustomValidity("");
    if(!destination)return;
    const {prefix,makeFolder}=destination;
    const name=makeFolder?input.value.trim():input.value.trim().replace(/\.md$/i,"").trim();
    const path=prefix+name;
    if(!name || /^[.]|[\\/:*?"<>|#\[\]]/.test(name) || name.endsWith("."))
      input.setCustomValidity(makeFolder?"유효한 폴더 이름을 입력하세요.":"유효한 문서 이름을 입력하세요.");
    else if(makeFolder && info.folders.has(path))
      input.setCustomValidity("같은 이름의 폴더가 이미 있습니다.");
    else if(byPath.has(tidy(path+".md")))
      input.setCustomValidity("같은 이름의 문서가 이미 있습니다.");
    else if(info?.configData && !makeRelations.policy(info.configData).allows(makeFolder?path:path+".md"))
      input.setCustomValidity("현재 위키의 표시 범위 밖입니다.");
    if(!input.reportValidity())return;
    input.value=name;
    $("createDialog").close("yes");
  };
  $("newName").oninput=e=>e.target.setCustomValidity("");
  $("cancelCreate").onclick=()=>$("createDialog").close();
  async function child(source=current,insert=null,seed="",{makeFolder=false}={}){
    if(busy || syncing || mode!=="cloud" || wikiConfig.readOnly || !Drive.active ||
       (insert && (!editing || stale || !canEdit)))return;
    const input=$("newName"),dialog=$("createDialog");
    const folder=source?.mimeType==="application/vnd.google-apps.folder";
    const parentId=folder?source.id:project;
    const prefix=folder?source.path+"/":source?.path.slice(0,source.path.lastIndexOf("/")+1)||"";
    if(makeFolder && !folder)return;
    $("newNameLabel").textContent=makeFolder?"폴더 이름":"문서 이름";
    $("confirmCreate").textContent=makeFolder?"폴더 만들기":"문서 만들기";
    input.placeholder=makeFolder?"예: 회의 자료":"예: 주간 회의록";
    $("createTitle").textContent=makeFolder?"하위 폴더 만들기":source?"하위 문서 만들기":"새 문서";
    input.value=seed;
    input.setCustomValidity("");
    let target;
    try{
      if(source && !folder)target=Drive.childLocation(info.rows,source);
    }catch(e){status(e.message,true);message(e.message);return}
    destination={makeFolder,prefix:prefix+(target?target.name+"/":"")};
    $("targetFolder").textContent="저장 위치 · "+$("projectName").textContent.trim()+" / "+(destination.prefix.slice(0,-1)||"최상위");
    $("createHint").textContent=makeFolder?"선택한 위치에 빈 폴더를 만듭니다.":
      (target && !target.dir?"상위 문서와 같은 이름의 폴더를 먼저 만듭니다. ":"")+
      (insert?"새 문서를 즉시 만들고 본문에 링크를 넣습니다. 편집을 취소해도 파일은 남습니다.":
       target?"부모 본문은 그대로 두고 하단 목록에 표시합니다.":"이 폴더에 Markdown 파일을 만듭니다.");
    busy=true;revision++;controls();status();
    let created,dir;
    try{
      const confirmed=ask(dialog);
      input.focus();
      if(!await confirmed)return;
      const name=input.value;
      if(target)dir=await Drive.childFolder(project,source,target.dir);
      else if(folder && !makeFolder){
        const live=await Drive.meta(source.id);
        if(live.trashed || live.name!==source.name || live.parents?.[0]!==source.parents[0] || live.mimeType!==source.mimeType)
          throw Error("폴더가 변경되었습니다. 동기화 후 다시 시도하세요.");
      }
      created=makeFolder?await Drive.createFolder(project,source,name):await Drive.create(dir?.id||parentId,name+".md","text/markdown","# "+name+"\n\n");
      const row=makeFolder?created:await Drive.meta(created.id);
      if(!row.id || row.trashed || row.name!==(makeFolder?name:name+".md") || row.parents?.[0]!== (dir?.id||parentId))
        throw Error("새 파일의 위치를 확인하세요.");
      const {rows,entries:previous,linkTargets,home,...settings}=info;
      const added=dir&&!target.dir?[dir,row]:[row];
      const next=Drive.assemble(project,rows.concat(added),settings.configData && makeRelations.policy(settings.configData),settings);
      if(makeFolder && next.folders.get(prefix+name)?.id!==created.id)
        throw Error("새 폴더의 위치를 확인하세요.");
      if(!makeFolder && (next.entries.length!==previous.length+1 || !next.entries.some(x=>x.id===created.id)))
        throw Error("새 문서가 현재 위키에 표시되지 않습니다.");
      const known=new Set(rows.map(x=>x.id));
      next.linkTargets.push(...linkTargets.filter(x=>!known.has(x.id)));
      info=next;
      installList(next.entries);
      if(!makeFolder)Knowledge.registerCreated(byId.get(created.id));
      void saveList();
      if(source)branchState.set(folder?source.path:source.path.slice(0,-3),true);
      files();
      if(makeFolder){
        notifyFile("‘"+name+"’ 하위 폴더를 만들었습니다.");
        return;
      }
      if(insert)insert(name,wikiRelations.driveUrl(created.id));
      showChildren();
      if(editing)status(insert?"하위 문서를 만들었습니다. 부모 문서의 링크는 원본 저장 시 반영됩니다.":"하위 문서를 만들었습니다.");
    }catch(e){
      const hint=created?(makeFolder?"폴더를 만들었습니다. 동기화 후 확인하세요. ":"파일을 만들었습니다. 동기화 후 확인하세요. "):dir&&!target?.dir?"새 폴더가 생성되었습니다. 동기화 후 확인하세요. ":"";
      status(hint+e.message,true);message(hint+e.message);return;
    }finally{busy=false;controls()}
    if(created && !editing && byId.has(created.id)){
      if(await openDoc(byId.get(created.id)) && canEdit)await start();
    }
  }
  let noticeTimer, pendingUndo;
  function dismissNotice(){
    clearTimeout(noticeTimer);
    pendingUndo=null;
    $("fileNotice").hidden=true;
  }
  function notifyFile(text,run){
    dismissNotice();
    if(run)pendingUndo={run,drive:project,account:Drive.user?.sub,expires:performance.now()+15000};
    $("fileNotice").hidden=false;
    $("fileNoticeText").textContent=text;
    $("fileNoticeText").title=text;
    $("undoFile").hidden=!run;
    noticeTimer=setTimeout(dismissNotice,run?15000:5500);
  }
  $("dismissNotice").onclick=dismissNotice;
  $("undoFile").onclick=async()=>{
    if(!pendingUndo || busy || syncing)return;
    const action=pendingUndo;
    dismissNotice();
    if(mode!=="cloud" || wikiConfig.readOnly || project!==action.drive || !action.account ||
       Drive.user?.sub!==action.account || performance.now()>=action.expires)return;
    busy=true;revision++;controls();
    try{
      const result=await action.run();
      notifyFile(result);
    }catch(err){
      notifyFile(err.status===412?"원본이 변경되어 실행 취소를 중단했습니다.":err.message);
    }finally{busy=false;controls()}
  };
  function renamedList(plan,name){
    const {entries:old,linkTargets,rows,home,...settings}=info;
    const policy=settings.configData && makeRelations.policy(settings.configData);
    const updated=rows.map(row=>row.id===plan.doc.id ? {...row,name:name+row.name.slice(-3)} :
      row.id===plan.dir?.id ? {...row,name} : row);
    const next=Drive.assemble(project,updated,policy,settings);
    const visible=new Set(next.entries.map(e=>e.id));
    if(old.length!==visible.size || old.some(e=>!visible.has(e.id)) || home?.id!==next.home?.id)
      throw Error("이 이름은 위키 표시 범위 또는 홈 설정에 영향을 줍니다. Drive 설정을 확인하세요.");
    // Attachments added in this editing session are not in the inventory yet.
    const known=new Set(rows.map(row=>row.id));
    next.linkTargets.push(...linkTargets.filter(e=>!known.has(e.id)));
    return next;
  }
  function renameFile(){
    if(mode!=="cloud" || !editing || !current || busy || syncing || stale)return;
    const button=$("renameFile"), doc=current, original=doc.name.slice(0,-3);
    const folder=info.rows.find(row=>row.mimeType==="application/vnd.google-apps.folder" &&
      row.parents?.[0]===doc.parents?.[0] && row.name===original);
    button.after($("renameTemplate").content.cloneNode(true));
    const form=$("renameForm"), renameInput=$("renameName");
    $("renameScope").textContent=folder ? "파일과 같은 이름의 폴더도 함께 변경됩니다." : "본문 저장과 별도로 파일명이 변경됩니다.";
    renameInput.value=original;
    renameInput.oninput=()=>renameInput.setCustomValidity("");
    function closeForm(){
      form.removeEventListener("focusout",leave);
      form.remove();
    }
    function leave(event){
      if(!form.contains(event.relatedTarget))closeForm();
    }
    function cancel(){
      closeForm();
      button.focus({preventScroll:true});
    }
    $("cancelRename").onclick=cancel;
    form.addEventListener("focusout",leave);
    form.onmousedown=event=>{
      if(event.target.closest("button"))event.preventDefault();
    };
    form.onkeydown=event=>{
      if(event.isComposing || event.keyCode===229)return;
      if(event.key==="Escape"){
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }else if((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="s"){
        event.preventDefault();
        event.stopPropagation();
        form.requestSubmit();
      }
    };
    form.onsubmit=event=>{
      event.preventDefault();
      if(!form.isConnected || current!==doc || !editing || busy || syncing || stale)return;
      const name=renameInput.value.trim().replace(/\.md$/i,"").trim();
      if(!name || name.startsWith(".") || /[\\/:*?"<>|#\[\]]/.test(name) || name.endsWith("."))
        renameInput.setCustomValidity("유효한 파일명을 입력하세요.");
      if(!renameInput.reportValidity())return;
      if(name===original)return cancel();
      closeForm();
      void applyRename(name,original,folder);
    };
    renameInput.focus({preventScroll:true});
    renameInput.select();
  }
  async function applyRename(name,original,folder){
    busy=true;revision++;controls();status();
    try{
      const plan=await Drive.renamePlan(project,current,version,"");
      if(plan.dir?.id!==folder?.id)throw Error("폴더 구성이 변경되었습니다. 동기화 후 다시 시도하세요.");
      // A legacy display match never authorizes renaming a different folder.
      tree ??= buildTree();
      function paired(node){
        if(node.page?.id===current.id && node.children.size)return node;
        for(const child of node.children.values()){
          const match=paired(child);
          if(match)return match;
        }
      }
      const shown=paired(tree);
      if((shown && (!plan.dir || shown.name!==original)) ||
         (plan.dir && !info.rows.some(r=>r.id===plan.dir.id && r.name===original)))
        throw Error("탐색 메뉴와 Drive의 폴더 이름이 일치하지 않습니다. 동기화 후 파일과 폴더 이름을 확인하세요.");
      const reverse=await renameAndRefresh(plan,name);
      notifyFile("‘"+original+"’ → ‘"+name+"’ "+(plan.dir?"파일과 폴더 이름":"파일명")+"을 변경했습니다.",async()=>{
        await renameAndRefresh(reverse,original);
        return "‘"+original+"’"+(plan.dir?" 파일과 폴더 이름":" 파일명")+"을 복원했습니다.";
      });
    }catch(err){status(err.message,true)}
    finally{busy=false;controls()}
  }
  async function renameAndRefresh(plan,name){
    const next=renamedList(plan,name);
    const results=await Drive.rename(project,plan,name);
    for(const row of [...next.rows,...next.entries]){
      const result=results.find(r=>r.id===row.id);
      if(result)row.version=result.version;
    }
    info=next;
    installList(info.entries);
    if(current){
      current=byId.get(current.id);
      if(current.id===plan.doc.id)version=results[0].version;
      Knowledge.refreshPaths();
      showPath(current);
      if(!editing || $("panes").dataset.view==="preview")render(editing?$("source").value:base);
      else showChildren();
    }
    files();
    await saveList();
    // Reverse only the exact file/folder versions returned by this write.
    return {doc:{...plan.doc,name:results[0].title,version:results[0].version},
      dir:plan.dir && {...plan.dir,name,version:results[1].version}};
  }
  async function restoreDeleted(deleted,landing){
    const restored=await Drive.restoreDocument(project,deleted);
    try{
      const {rows,entries:old,linkTargets,home,...settings}=info;
      const updated=rows.filter(row=>row.id!==restored.id).concat(restored);
      const next=Drive.assemble(project,updated,settings.configData && makeRelations.policy(settings.configData),settings);
      const known=new Set(updated.map(row=>row.id));
      next.linkTargets.push(...linkTargets.filter(e=>!known.has(e.id)));
      const doc=next.entries.find(e=>e.id===restored.id);
      if(!doc)throw Error();
      info=next;
      installList(next.entries);
      Knowledge.registerCreated(doc);
      await saveList();
      files();
      if(!editing && !changed && current?.id===landing){
        reset(doc,await Knowledge.openBody(doc));
        $("graph").disabled=false;
      }else if(current){
        current=byId.get(current.id);
        showPath(current);
        if(!editing || $("panes").dataset.view==="preview")render(editing?$("source").value:base);
        else showChildren();
      }
      return "‘"+restored.name+"’ 문서를 복원했습니다.";
    }catch{
      return "Drive에 문서를 복원했습니다. 목록을 다시 동기화하세요.";
    }
  }
  $("deleteDoc").onclick=async()=>{
    if(mode!=="cloud" || wikiConfig.readOnly || !current || editing || changed || busy || syncing)return;
    closeDocMenu();
    $("docMore").focus();
    const doc=current, expected=version;
    $("trashPath").textContent=doc.path;
    busy=true;revision++;controls();
    let moved;
    try{
      if(!await ask($("trashDialog")) || current!==doc || version!==expected)return;
      const {rows,entries:previous,linkTargets,home,...settings}=info;
      const next=Drive.assemble(project,rows.filter(row=>row.id!==doc.id),
        settings.configData && makeRelations.policy(settings.configData),settings);
      const known=new Set(rows.map(row=>row.id));
      next.linkTargets.push(...linkTargets.filter(e=>!known.has(e.id)));
      moved=await Drive.trashDocument(doc,expected);
      current=null;
      base=version=$("source").value="";
      canEdit=stale=false;
      $("path").replaceChildren();
      $("preview").replaceChildren();
      $("backlinks").replaceChildren();
      $("related").hidden=true;
      history.replaceState({project},"",webUrl);
      info=next;
      installList(info.entries);
      await Knowledge.dropRevoked(info.entries);
      await saveList();
      await Knowledge.init(true);
      files();
      if(homeDoc)reset(homeDoc,await Knowledge.openBody(homeDoc));
      else message(emptyMessage());
    }catch(err){
      status(moved?"문서를 휴지통으로 옮겼습니다. 목록을 다시 동기화하세요.":err.status===412?
        "원본이 변경되어 삭제를 중단했습니다. 동기화 후 다시 시도하세요.":err.message,true);
    }finally{
      busy=false;controls();
      if(moved){
        const landing=current?.id;
        notifyFile("‘"+doc.name+"’ 문서를 휴지통으로 옮겼습니다.",()=>restoreDeleted(moved,landing));
      }
    }
  };
  $("create").onclick=()=>child();
  return {dismissNotice,start,child,renameFile,controlsForFolder,status,get canUpload(){return folderAllowed}};
})();
