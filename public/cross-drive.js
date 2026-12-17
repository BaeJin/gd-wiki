// Resolve only by file ID. No destination names or membership lists are shipped.
const CrossDrive = (() => {
  const dialog = document.createElement("dialog");
  dialog.id = "crossDrive";
  dialog.setAttribute("aria-labelledby","crossTitle");
  dialog.setAttribute("aria-describedby","crossStatus");
  dialog.innerHTML = `
    <h2 id="crossTitle">문서 확인</h2>
    <p id="crossRoute"></p><strong id="crossName"></strong>
    <p id="crossStatus" role="status"></p>
    <div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap">
      <a id="crossOriginal" target="_blank" rel="noopener noreferrer">Drive에서 확인 ↗</a>
      <button id="crossCancel" autofocus>취소</button>
      <button id="crossGo" class="primary">이동</button>
      <button id="crossAdd" class="primary" hidden>추가하고 열기</button>
    </div>`;
  document.body.append(dialog);
  dialog.style.cssText="width:min(460px,94vw);padding:clamp(14px,4vw,24px);overflow-wrap:anywhere";
  const part = name => dialog.querySelector("#cross"+name);
  let active;
  const alive = s => active===s && dialog.open && project===s.from &&
    current?.id===s.source && Drive.active && !editing;
  part("Cancel").onclick=()=>dialog.close();
  dialog.oncancel=e=>{if (active?.saving) e.preventDefault();};
  function offer(s, label) {
    const saved=savedDriveIds.includes(s.to);
    part("Title").textContent=saved ? "다른 공유 드라이브로 이동" :
      "‘"+label+"’"+(s.id ? "의 문서를 열까요?" : " 드라이브를 열까요?");
    part("Status").textContent=saved ? "이 문서를 열까요? 브라우저의 뒤로 가기로 돌아올 수 있습니다." :
      "아직 내 목록에 추가하지 않은 드라이브입니다.";
    part("Go").textContent=saved ? "이동" : "이번만 열기";
    part("Go").classList.toggle("primary",saved);
    part("Go").hidden=false;
    part("Add").hidden=saved;
  }
  function direct({item,doc}) {
    if (dialog.open || busy || editing || !Drive.active) return;
    const s=active={id:doc,source:current?.id,from:project,to:item.id};
    part("Original").hidden=true;
    part("Name").textContent=part("Route").textContent="";
    part("Cancel").textContent="취소";
    offer(s,item.label);
    dialog.showModal();
  }
  dialog.onclose=()=>{if(!dialog.open) active=null;};
  function stop(text) {
    part("Add").hidden=part("Go").hidden=true;
    part("Cancel").textContent="닫기";
    part("Status").textContent=text;
  }
  async function open(id, fallback) {
    if (!current || busy || editing || dialog.open || mode!=="cloud") return;
    const s=active={id,source:current.id,from:project};
    part("Title").textContent="문서 확인";
    part("Name").textContent=part("Route").textContent="";
    part("Status").textContent="Google Drive에서 문서와 열람 권한을 확인하고 있습니다…";
    part("Original").href=wikiRelations.driveUrl(id);
    part("Original").hidden=part("Add").hidden=part("Go").hidden=true;
    part("Cancel").textContent="취소";
    dialog.showModal();
    try {
      const f=await Drive.meta(id);
      if (!alive(s)) return;
      if (f.id===id && f.driveId && f.driveId!==project && !f.trashed &&
          !/\.md$/i.test(f.name) && !f.mimeType?.startsWith("application/vnd.google-apps.")) {
        part("Title").textContent="다른 공유 드라이브의 첨부파일";
        part("Name").textContent=f.name;
        part("Original").hidden=false;
        return stop("첨부파일은 Google Drive에서 열 수 있습니다.");
      }
      if (!f.driveId || f.driveId===project || f.trashed || !/\.md$/i.test(f.name) ||
          f.mimeType?.startsWith("application/vnd.google-apps.")) {
        if (fallback) {dialog.close();fallback();return;}
        part("Original").hidden=false;
        stop("이 문서는 Google Drive에서 확인해 주세요.");
        return;
      }
      if (f.id!==id || f.capabilities?.canDownload!==true)
        return stop("이 문서의 본문을 읽을 권한이 없습니다.");
      let dest=projectList.find(x=>x.id===f.driveId);
      if (!dest) {
        const latest=await Drive.projects();
        if (!alive(s)) return;
        dest=latest.find(x=>x.id===f.driveId);
        if (dest) projectList.push({...dest,label:dest.name});
      }
      s.to=f.driveId;
      part("Title").textContent="다른 공유 드라이브로 이동";
      part("Route").textContent=(projectList.find(x=>x.id===project)?.label||"현재 드라이브")+
        "  →  "+(dest?.label||dest?.name||"외부 공유 드라이브");
      part("Name").textContent=f.name.replace(/\.md$/i,"");
      if (!dest) {
        part("Original").hidden=false;
        return stop("위키에서 이 드라이브의 목록을 열 수 없습니다. 공유받은 파일은 Drive에서 확인하세요.");
      }
      offer(s,dest.label||dest.name);
    } catch(e) {
      if (!alive(s)) return;
      if (fallback && [403,404].includes(e.status)) {dialog.close();fallback();return;}
      stop([403,404].includes(e.status)?"접근 권한이 없거나 문서를 찾을 수 없습니다.":"문서를 확인하지 못했습니다. 잠시 후 다시 시도하세요.");
    }
  }
  part("Go").onclick=()=>proceed(false);
  part("Add").onclick=()=>proceed(true);
  async function proceed(add) {
    const s=active;
    if (!s?.to || !alive(s) || busy || part("Go").hidden || (add && part("Add").hidden)) return;
    part("Add").hidden=part("Go").hidden=true;
    part("Status").textContent="대상 드라이브의 범위와 문서 권한을 확인하고 있습니다…";
    try {
      const cached=await Knowledge.cache(null,cacheKey(s.to)).catch(()=>null);
      const changes=await Drive.refresh(s.to,cached);
      if (!alive(s)) return;
      const view=await Drive.wiki(s.to,changes.rows);
      let jump={view,cursor:changes.cursor};
      if (s.id) {
        const target=view.entries.find(x=>x.id===s.id && isMD(x));
        if (!alive(s)) return;
        if (!target || target.capabilities?.canDownload!==true || target.trashed)
          return stop("대상 문서가 위키 범위에 없거나 열람 권한이 없습니다.");
        const matches=f=>f.driveId===s.to && f.id===s.id && !f.trashed &&
          f.capabilities?.canDownload===true && f.name===target.name &&
          f.parents?.[0]===target.parents?.[0];
        const before=await Drive.meta(s.id);
        if (!alive(s)) return;
        if (!matches(before))
          return stop("문서 위치나 권한이 바뀌었습니다. 링크를 다시 열어 주세요.");
        const data=await Drive.read(s.id);
        if (!alive(s)) return;
        const check=await Drive.meta(s.id);
        if (!alive(s)) return;
        if (!matches(check) || check.version!==data.version)
          return stop("문서 위치나 권한이 바뀌었습니다. 링크를 다시 열어 주세요.");
        jump={...jump,id:s.id,data};
      }
      if (!alive(s)) return;
      if (busy || syncing) {
        part("Status").textContent="동기화가 끝나면 다시 선택해 주세요.";
        part("Go").hidden=false;
        part("Add").hidden=savedDriveIds.includes(s.to);
        return;
      }
      if (add) {
        s.saving=savingChoice=part("Cancel").disabled=true;
        part("Status").textContent="내 드라이브 목록에 추가하고 있습니다…";
        try {
          const ids=await Drive.setPreference(s.to,true);
          if (!alive(s)) return;
          savedDriveIds=ids;
        } catch (err) {
          if (alive(s)) {
            part("Status").textContent="목록을 저장하지 못했습니다. 이번만 열거나 다시 시도해 주세요.";
            part("Go").hidden=part("Add").hidden=false;
          }
          return;
        } finally {
          s.saving=savingChoice=part("Cancel").disabled=false;
        }
      }
      dialog.close();
      await connect(s.to,jump);
    } catch(e) {
      if (alive(s)) stop([403,404].includes(e.status)?"접근 권한이 없거나 문서를 찾을 수 없습니다.":"대상 문서를 열지 못했습니다. 잠시 후 다시 시도하세요.");
    }
  }
  return {open,direct};
})();
