const demoDocs = [
  {id:"start",path:"01 시작하기.md",body:"# GD Wiki\n\n작은 팀의 기록을 연결해 보세요. 이 예시에서 수정한 내용은 새로고침하면 사라집니다.\n\n## 프로젝트 노트\n\n- [[02 회의 기록]]\n- [[03 작업 목록]]"},
  {id:"notes",path:"02 회의 기록.md",body:"# 회의 기록\n\n이번 주에는 첫 사용 안내를 개선합니다.\n\n결정한 일은 [[03 작업 목록]]에 정리합니다."},
  {id:"tasks",path:"03 작업 목록.md",body:"# 작업 목록\n\n- [x] 프로젝트 폴더 정리\n- [ ] 첫 사용 안내 작성\n\n[[01 시작하기]]"}
];
const $ = (id) => document.getElementById(id);

function setupNavigationWidth() {
  const shell = $("navigation").parentElement;
  const handle = $("navResize"), toggle = $("navEdge");
  const desktop = matchMedia("(min-width:741px)");
  const key = "gd.navigation.v1";
  const min = 210, collapseAt = 125;
  let width = 288, closed = false, drag = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Number.isFinite(saved?.width)) width = saved.width;
    closed = saved?.closed === true;
  } catch {}

  const limit = () => Math.max(min, Math.min(640, document.documentElement.clientWidth - 490));
  let mobileOpen = false;
  const main = shell.querySelector("main");
  const clamp = value => Math.round(Math.max(min, Math.min(limit(), value)));
  function render() {
    const hidden = desktop.matches ? closed : !mobileOpen;
    shell.classList.toggle("show-navigation", !desktop.matches && mobileOpen);
    main.inert = !desktop.matches && mobileOpen;
    $("navigation").inert = hidden;
    const size = drag?.size ?? (hidden ? 0 : clamp(width));
    // Keep labels at a readable width as the panel slides past the left edge.
    if (!hidden) shell.style.setProperty("--nav-panel", clamp(width) + "px");
    shell.style.setProperty("--nav-width", size + "px");
    shell.classList.toggle("nav-closed", hidden);
    toggle.setAttribute("aria-expanded", String(!hidden));
    toggle.title = hidden ? "탐색창 열기" : desktop.matches ? "탐색창 접기" : "문서로 돌아가기";
    toggle.setAttribute("aria-label", toggle.title);
    handle.setAttribute("aria-valuemin", min);
    handle.setAttribute("aria-valuemax", limit());
    handle.setAttribute("aria-valuenow", clamp(width));
    handle.setAttribute("aria-valuetext", clamp(width) + "픽셀");
  }
  function commit(animate = false) {
    shell.classList.toggle("nav-slide", animate);
    render();
    try { localStorage.setItem(key, JSON.stringify({ width, closed })); } catch {}
  }
  function showMobileNavigation(open) {
    mobileOpen = open;
    render();
  }
  toggle.onclick = () => {
    if (!desktop.matches) return showMobileNavigation(!mobileOpen);
    closed = !closed;
    commit(true);
  };
  let start;
  shell.addEventListener("touchstart", e => {
    start = null;
    if (desktop.matches || e.touches.length !== 1 ||
        e.target.closest("input, textarea, select, pre, table, [contenteditable]")) return;
    for (let node = e.target; node !== shell; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
    }
    start = e.touches[0];
  }, { passive:true });
  shell.addEventListener("touchcancel", () => { start = null; });
  shell.addEventListener("touchend", e => {
    if (!start || desktop.matches) return;
    const end = e.changedTouches[0];
    const dx = end.clientX - start.clientX, dy = end.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > Math.max(60, 1.6 * Math.abs(dy))) showMobileNavigation(dx > 0);
  }, { passive:true });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && mobileOpen && !document.querySelector(".folder-menu:popover-open") && !document.querySelector("dialog[open]"))
      showMobileNavigation(false);
  });
  desktop.addEventListener("change", () => showMobileNavigation(false));
  handle.onkeydown = e => {
    if (e.key === "ArrowLeft") width = clamp(clamp(width) - 16);
    else if (e.key === "ArrowRight") width = clamp(clamp(width) + 16);
    else if (e.key === "Home") width = min;
    else if (e.key === "End") width = limit();
    else if (e.key === "Enter") closed = true;
    else return;
    e.preventDefault();
    commit(closed);
    if (closed) toggle.focus({ preventScroll:true });
  };
  handle.onpointerdown = e => {
    if (drag || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    drag = { id:e.pointerId, offset:e.clientX - main.getBoundingClientRect().left, original:width };
    shell.classList.remove("nav-slide");
    // The shell stays visible and keeps capture even when the handle disappears.
    shell.setPointerCapture(e.pointerId);
    shell.classList.add("nav-drag");
  };
  shell.addEventListener("pointermove", e => {
    if (drag?.id !== e.pointerId) return;
    const size = e.clientX - drag.offset;
    drag.size = Math.round(Math.max(0, Math.min(limit(), size)));
    width = clamp(size);
    render();
  });
  function finish(e) {
    if (drag?.id !== e.pointerId) return;
    closed = e.type === "pointerup" && drag.size < collapseAt;
    if (closed || e.type !== "pointerup") width = drag.original;
    const slide = drag.size < min || e.type !== "pointerup";
    drag = null;
    shell.classList.remove("nav-drag");
    commit(slide);
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    shell.addEventListener(event, finish);
  shell.addEventListener("transitionend", e => {
    if (e.target === shell && e.propertyName === "grid-template-columns")
      shell.classList.remove("nav-slide");
  });
  window.addEventListener("resize", render);
  render();
  return {
    showDocumentPane:()=>showMobileNavigation(false),
    showFolderPane(){
      if(desktop.matches){closed=false;render()}
      else showMobileNavigation(true);
    }
  };
}
const {showDocumentPane,showFolderPane} = setupNavigationWidth();
const md = window.markdownit({ html: false, linkify: true, breaks: false });
// Crepe serializes empty paragraphs as a standalone break. Keep arbitrary HTML disabled.
md.core.ruler.after("inline","empty-paragraph",state=>{
  for(const token of state.tokens){
    if(token.type==="inline" && token.content==="<br />" && token.children?.length===1)
      token.children[0].content="\u00a0";
  }
});
const tidy = (s) => s.normalize("NFC").toLowerCase();
let entries = [],
  current = null,
  base = "",
  version = "",
  editing = false,
  changed = false,
  busy = false,
  stale = false,
  mode = "demo",
  canEdit = true,
  revision = 0,
  paint = 0,
  blobUrls = [];
const message = (s) => {
  $("status").textContent = s;
};
const isMD = (e) => !e.linkOnly && /\.md$/i.test(e.path);
const wikiRelations = makeRelations(md, window.jsyaml);
const byPath = wikiRelations.byPath;
let byId = new Map(), homeDoc;
function indexFiles() {
  tree = null;
  childCache = null;
  const targets = mode === "cloud" && info ? entries.concat(info.linkTargets) : entries;
  byId = new Map(targets.map((e) => [e.id, e]));
  wikiRelations.index(targets);
}
let tree;
function buildTree() {
  const top = { children: new Map() };
  function branch(path) {
    const parts = path.split("/");
    let prefix = "", node = top, parentNode;
    for (const part of parts) {
      const key = prefix + part;
      if (!node.children.has(key))
        node.children.set(key, { name: part, key, children: new Map() });
      parentNode = node;
      node = node.children.get(key);
      prefix = key + "/";
    }
    return {node,parentNode};
  }
  for (const e of entries) {
    if (!isMD(e)) continue;
    const {node,parentNode}=branch(e.path.replace(/\.md$/i,""));
    // Prefer exact sibling names. Never pick a duplicate by list order.
    if (node.page || node.ambiguous) {
      const addLeaf = page => parentNode.children.set(Symbol(), {
        name: node.name, key: node.key, page, children: new Map()
      });
      if (node.page) addLeaf(node.page);
      delete node.page;
      node.ambiguous = true;
      addLeaf(e);
    } else node.page = e;
  }
  LegacyNames.pairPages(top);
  // Include real empty folders, without exposing attachment-only directories
  // or using legacy name matching to decide which Drive folder to write to.
  if(mode==="cloud" && info?.folders){
    const occupied=new Set(info.rows.map(row=>row.parents?.[0]));
    const policy=info.configData && makeRelations.policy(info.configData);
    for(const [path,dir] of info.folders){
      if(!dir || occupied.has(dir.id) || (policy && !policy.allows(path,true)))continue;
      branch(path).node.emptyFolder=true;
    }
  }
  return top;
}
// Use the same visible folder/page pairs as the navigation, even during search.
function documentTrail(e) {
  tree ??= buildTree();
  let node = tree, key = "";
  return e.path.split("/").slice(0,-1).map(name => {
    key = key ? key + "/" + name : name;
    node = node?.children.get(key);
    const page = node?.page;
    return { name, page: page?.capabilities?.canDownload === false ? undefined : page };
  });
}
function showPath(e) {
  const path = $("path");
  path.replaceChildren();
  const parts=documentTrail(e);
  if(parts.length){
    const trail=document.createElement("div");
    trail.className="trail"+(parts.length===2?" two":"");
    const separator=cls=>{
      const icon=document.createElement("i");
      icon.className=cls;
      icon.setAttribute("aria-hidden","true");
      icon.textContent="›";
      trail.append(icon);
    };
    parts.forEach(({name,page},index)=>{
      const last=index===parts.length-1;
      const cls=last?"last":index===0?"first":"middle";
      const part=document.createElement(page?"button":"span");
      part.className=cls;
      part.textContent=name;
      part.title=page?.path||name;
      if(page)part.onclick=()=>openDoc(page);
      trail.append(part);
      if(!last)separator(cls);
      if(!index && !last){
        const toggle=document.createElement("button");
        toggle.className="expand-trail collapse-part";
        function expand(open){
          trail.classList.toggle("expanded",open);
          toggle.textContent=open?"접기":"···";
          toggle.title=open?"경로 접기":"전체 경로 보기";
          toggle.setAttribute("aria-label",toggle.title);
          toggle.setAttribute("aria-expanded",String(open));
        }
        expand(false);
        toggle.onclick=()=>{
          const open=!trail.classList.contains("expanded");
          if(open)trail.append(toggle);
          else trail.insertBefore(toggle,trail.querySelector("i.collapse-part"));
          expand(open);
          toggle.focus({preventScroll:true});
        };
        trail.append(toggle);
        separator("collapse-part");
      }
    });
    path.append(trail);
  }
  const title = document.createElement("span");
  title.className="filename";
  title.setAttribute("aria-current","page");
  title.title = e.path;
  title.textContent = e.path.split("/").pop().replace(/\.md$/i,"");
  path.append(title);
  if (mode === "cloud" && !wikiConfig.readOnly) {
    const rename = document.createElement("button");
    rename.id = "renameFile";
    rename.className="filename";
    rename.hidden = !editing || mode!=="cloud";
    title.hidden = editing;
    rename.title = "파일명 변경";
    rename.textContent = title.textContent;
    rename.setAttribute("aria-label","파일명 변경 · " + title.textContent);
    rename.onclick = Editor.renameFile;
    path.append(rename);
  }
  closeDocMenu();
  documentActions();
}
let headerWidth=0, visibleActions=-1;
function placeActions(){
  // Share stays first. The remaining actions keep their order in both places.
  const actions=[$("driveShortcut"),$("graph"),$("create")];
  $("graph").hidden=!current;
  const count=!current?3:[430,540,650].filter(width=>headerWidth>width).length;
  if(visibleActions===count)return;
  visibleActions=count;
  closeDocMenu();
  $("docMore").parentElement.before(...actions.slice(0,count));
  $("docMenu").prepend(...actions.slice(count));
}
function documentActions(){
  placeActions();
  const link=$("driveShortcut"),more=$("docMore");
  link.hidden=!webUrl || !current;
  $("shareDoc").hidden=link.hidden;
  $("shareDoc").disabled=link.disabled=busy;
  more.hidden=!current;
  if(!current)closeDocMenu();
  const label=current?"하위 문서 만들기":"새 문서";
  $("create").title=label;
  $("create").setAttribute("aria-label",label);
}
function closeDocMenu(){
  $("docMenu").hidden=true;
  $("docMore").setAttribute("aria-expanded","false");
}
function registerRow(e, row) {
  row.dataset.docId = e.id;
  if (current?.id === e.id) row.setAttribute("aria-current", "page");
}
new ResizeObserver(([entry])=>{
  headerWidth=entry.contentRect.width;
  placeActions();
}).observe(document.querySelector(".top"));
function documentUrl(id){
  return webUrl+"&doc="+encodeURIComponent(id);
}
function folderUrl(id){
  return webUrl+"&folder="+encodeURIComponent(id);
}
let shareTimer;
async function copyLink(url,service){
  const drive=project;
  clearTimeout(shareTimer);
  $("shareNotice").hidden=true;
  try{
    await navigator.clipboard.writeText(url);
    $("shareNotice").textContent=service+" 링크를 복사했습니다.";
    $("shareNotice").hidden=false;
    shareTimer=setTimeout(()=>{$("shareNotice").hidden=true},2500);
  }catch{
    if(project!==drive || document.body.classList.contains("locked"))return;
    $("shareTitle").textContent=service+" 링크 복사";
    $("shareUrl").value=url;
    $("shareDialog").showModal();
    $("shareUrl").select();
  }
}
$("shareDoc").onclick=()=>{
  if(current && webUrl && !busy)void copyLink(documentUrl(current.id),brandName);
};
$("driveShortcut").onclick=()=>{
  if(current && webUrl && !busy)void copyLink(wikiRelations.driveUrl(current.id),"Google Drive");
};
$("docMore").onclick=()=>{
  if(!$("docMenu").hidden)return closeDocMenu();
  $("docMenu").hidden=false;
  $("docMore").setAttribute("aria-expanded","true");
  $("docMenu").querySelector("a[href]:not([hidden]),button:not([hidden]):enabled")?.focus();
};
$("docMenu").addEventListener("click",event=>{
  if(!event.target.closest("#driveShortcut,#create,#graph"))return;
  closeDocMenu();
  $("docMore").focus();
},true);
for(const event of ["pointerdown","focusin"])document.addEventListener(event,e=>{
  if(!$("docMenu").hidden && !e.target.closest(".doc-extra"))closeDocMenu();
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape" && !$("docMenu").hidden){
    closeDocMenu();
    $("docMore").focus();
  }
});
function selectRow(e) {
  const list = $("files");
  const row = list.querySelector(`[data-doc-id="${CSS.escape(e.id)}"]`);
  if (!row || !row.getClientRects().length) {
    files();
    return;
  }
  // Keep the existing scroll container, focus and expanded branches intact.
  list.querySelector("[aria-current]")?.removeAttribute("aria-current");
  row.setAttribute("aria-current", "page");
}
function docButton(e) {
  const button = document.createElement("button");
  button.textContent = e.path.split("/").pop().replace(/\.md$/i, "");
  button.title = e.path;
  registerRow(e, button);
  button.onclick = () => openDoc(e);
  return button;
}
function closeFolderMenu(){
  document.querySelector(".folder-menu:popover-open")?.hidePopover();
}
window.addEventListener("resize",closeFolderMenu);
$("files").addEventListener("scroll",closeFolderMenu);
function addFolderMenu(row,dir){
  const fragment=$("folderActions").content.cloneNode(true);
  const more=fragment.querySelector(".folder-more"), menu=fragment.querySelector(".folder-menu");
  const create=menu.querySelector("button");
  const newFolder=menu.querySelector(".new-folder");
  more.title=dir.name+" · 폴더 메뉴";
  more.setAttribute("aria-label",more.title);
  more.popoverTargetElement=menu;
  menu.onbeforetoggle=event=>{
    more.setAttribute("aria-expanded",String(event.newState==="open"));
    if(event.newState!=="open")return;
    const rect=more.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(rect.right-230,innerWidth-238))+"px";
    const above=innerHeight-rect.bottom<205 && rect.top>205;
    menu.style.top=above?"auto":rect.bottom+3+"px";
    menu.style.bottom=above?innerHeight-rect.top+3+"px":"auto";
    create.disabled=newFolder.disabled=busy || syncing;
  };
  create.hidden=newFolder.hidden=wikiConfig.readOnly;
  newFolder.onclick=()=>{
    menu.hidePopover();
    void Editor.child(dir,null,"",{makeFolder:true});
  };
  create.onclick=()=>{
    menu.hidePopover();
    void Editor.child(dir);
  };
  menu.querySelector(".copy-drive").onclick=()=>{
    menu.hidePopover();
    void copyLink("https://drive.google.com/drive/folders/"+encodeURIComponent(dir.id),"Google Drive");
  };
  menu.querySelector(".copy-wiki span").textContent=brandName+" 링크 복사";
  menu.querySelector(".copy-wiki").onclick=()=>{
    menu.hidePopover();
    void copyLink(folderUrl(dir.id),brandName);
  };
  row.append(fragment);
}
function leafRow(e) {
  const row=document.createElement("div");
  row.className="leaf-row";
  const button=docButton(e);
  button.className="leaf-page";
  row.append(button);
  return row;
}
let childTimer, childCache;
function directChildren(doc) {
  // Reuse the current document's directory until the Drive inventory changes.
  if(childCache?.rows===info.rows && childCache?.id===doc.id)return childCache.docs;
  const parent=doc.parents?.[0];
  const folders=info.rows.filter(x=>x.mimeType==="application/vnd.google-apps.folder" &&
    x.parents?.[0]===parent && x.name===doc.name.slice(0,-3));
  const docs=folders.length===1 && byPath.get(tidy(doc.path))?.id===doc.id
    ? entries.filter(e=>isMD(e) && e.parents?.[0]===folders[0].id && e.capabilities?.canDownload===true)
    : [];
  childCache={rows:info.rows,id:doc.id,docs};
  return docs;
}
function showChildren(){
  clearTimeout(childTimer);
  const section=$("unlinkedChildren"),list=$("childList");
  section.hidden=true;
  list.replaceChildren();
  if(!current || mode!=="cloud" || !info)return;
  const docs=directChildren(current);
  if(!docs.length)return;
  const refs=wikiRelations.extract(editing?$("source").value:base).refs;
  const linked=new Set(refs.map(ref=>resolveFile(ref,current)?.id));
  for(const doc of docs){
    if(linked.has(doc.id))continue;
    const button=document.createElement("button");
    button.textContent=doc.name.slice(0,-3);
    button.title=doc.path;
    button.onclick=()=>openDoc(doc);
    list.append(button);
  }
  $("childCount").textContent=list.childElementCount.toLocaleString();
  section.hidden=!list.childElementCount;
}
const branchState = new Map();
function drawBranch(branch, container) {
  for (const item of branch.children.values()) {
    if (!item.children.size && (!item.emptyFolder || item.page)) {
      if(item.page)container.append(leafRow(item.page));
      continue;
    }
    const children = document.createElement("div");
    const expanded = branchState.get(item.key) ??
      (item.page?.id === homeDoc?.id && !!item.page || current?.path.startsWith(item.key + "/"));
    function populate(open) {
      if (!open) children.replaceChildren();
      else if(!children.childElementCount && !item.children.size){
        const hint=document.createElement("div");
        hint.className="empty-folder";
        hint.textContent="빈 폴더";
        children.append(hint);
      }else if (!children.childElementCount) drawBranch(item, children);
    }
    if (item.page) {
      const row = document.createElement("div");
      const arrow = document.createElement("button");
      row.className = "branch-row";
      children.className = "branch-children";
      arrow.className = "branch-arrow";
      arrow.type = "button";
      function toggle(open) {
        arrow.setAttribute("aria-expanded", String(open));
        arrow.title = item.name + (open ? " 하위 목록 접기" : " 하위 목록 펼치기");
        arrow.setAttribute("aria-label", arrow.title);
        children.hidden = !open;
        populate(open);
      }
      arrow.onclick = () => {
        branchState.set(item.key, children.hidden);
        toggle(children.hidden);
      };
      const button = docButton(item.page);
      button.textContent = item.name;
      button.title = "문서 열기 · " + item.page.path;
      button.setAttribute("aria-label", item.name + " 문서 열기");
      const dir=mode==="cloud" && info?.folders?.get(item.key);
      if(dir)button.dataset.folderId=dir.id;
      row.append(arrow, button);
      container.append(row, children);
      toggle(!!expanded);
    } else {
      const group = document.createElement("details");
      const wrapper = document.createElement("div");
      wrapper.className="folder-row";
      const heading = document.createElement("summary");
      heading.title = "폴더 · " + item.key;
      heading.setAttribute("aria-label", item.name + " 폴더");
      heading.textContent = item.name;
      group.append(heading, children);
      wrapper.append(group);
      const dir=mode==="cloud" && info?.folders?.get(item.key);
      if(dir){
        heading.dataset.folderId=dir.id;
        addFolderMenu(wrapper,dir);
      }
      container.append(wrapper);
      group.open = !!expanded;
      group.ontoggle = () => {
        if (!group.isConnected) return;
        branchState.set(item.key, group.open);
        populate(group.open);
      };
      populate(group.open);
    }
  }
}
function revealFolder(id){
  const target=[...info.folders.values()].find(dir=>dir?.id===id);
  if(target){
    // Match the ID against visible branches, never an unrelated same-name path.
    tree ??= buildTree();
    let node=tree, prefix="";
    const keys=[];
    for(const part of target.path.split("/")){
      prefix=prefix?prefix+"/"+part:part;
      node=node.children.get(prefix);
      if(!node)break;
      keys.push(prefix);
    }
    if(node){
      for(const key of keys)branchState.set(key,true);
      showFolderPane();
      files();
      const row=$("files").querySelector('[data-folder-id="'+CSS.escape(id)+'"]');
      if(row){
        row.classList.add("shared-folder");
        row.focus({preventScroll:true});
        row.scrollIntoView({block:"center",inline:"nearest"});
        return;
      }
    }
  }
  Editor.status("공유받은 폴더를 찾을 수 없습니다. 위치와 접근 권한을 확인하세요.",true);
}
function files() {
  const q = tidy($("filter").value.trim()),
    list = $("files");
  const scroll = list.scrollTop;
  list.replaceChildren();
  const searching = !!(q || activeFilters);
  $("advanced").toggleAttribute("data-active", !!activeFilters);
  $("results").hidden = !searching;
  if (searching) {
    for (const e of entries)
      if (
        isMD(e) &&
        Knowledge.matches(e, q, activeFilters)
      )
        list.append(leafRow(e));
    $("resultCount").textContent = (activeFilters ? "고급 검색" : "검색") +
      " · " + list.children.length.toLocaleString() + "개";
  } else {
    tree ??= buildTree();
    drawBranch(tree, list);
  }
  if (!list.children.length) list.textContent = "찾은 문서가 없습니다.";
  list.scrollTop = scroll;
}
function resolveFile(target, source = current) {
  const driveId=wikiRelations.driveId(target);
  if (driveId) return mode === "cloud" ? (byId.get(driveId)?.linkOnly ? byId.get(driveId) : resolvePath(target, source)) : null;
  const id = Knowledge.boundId(source, target);
  return id ? byId.get(id) : resolvePath(target, source);
}
function resolvePath(target, source = current) {
  return wikiRelations.resolvePath(target, source);
}
const esc = md.utils.escapeHtml;
md.renderer.rules.wikilink = (ts, i) => {
  const m = ts[i].meta;
  return m.embed && /\.(png|jpe?g|webp|gif)$/i.test(m.target)
    ? '<img data-local="' + esc(m.target) + '" alt="' + esc(m.label) + '">'
    : '<a data-local="' + esc(m.target) + '">' + esc(m.label) + "</a>";
};
md.renderer.rules.image = (ts, i) => {
  const t = ts[i],
    src = t.attrGet("src") || "";
  return /^https?:\/\//i.test(src) && !wikiRelations.driveId(src)
    ? '<img loading="lazy" referrerpolicy="no-referrer" src="' +
        esc(src) +
        '" alt="' +
        esc(t.content) +
        '">'
    : '<img data-local="' + esc(src) + '" alt="' + esc(md.utils.unescapeAll(t.content)) + '">';
};
function render(body) {
  showChildren();
  if (editing) body = $("source").value;
  const n = ++paint;
  blobUrls.forEach(URL.revokeObjectURL);
  blobUrls = [];
  const box = $("preview");
  box.innerHTML = md.render(
    body.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ""),
  );
  for (const li of box.querySelectorAll("li")) {
    const node =
      li.firstChild?.nodeType === 3
        ? li.firstChild
        : li.firstElementChild?.firstChild;
    if (node?.nodeType === 3 && /^\[[ xX]\] /.test(node.data)) {
      const mark = document.createElement("input");
      mark.type = "checkbox";
      mark.disabled = true;
      mark.checked = node.data[1] !== " ";
      mark.style.width = "auto";
      node.before(mark);
      node.data = node.data.slice(3);
    }
  }
  const loadImage=mode==="cloud" && Drive.imageReader(project,()=>byId);
  let linkNumber = 0;
  for (const el of box.querySelectorAll("a,img[data-local]")) {
    const ordinal = el.tagName === "A" ? linkNumber++ : -1;
    const addr = el.dataset.local ?? el.getAttribute("href") ?? "";
    const driveTarget = mode === "cloud" && wikiRelations.driveId(addr) && resolvePath(addr);
    const driveId = mode === "cloud" && wikiRelations.driveId(addr);
    if (el.tagName==="IMG" && driveId) {
      loadImage(driveId).then(blob=>{
        if(n!==paint || !el.isConnected)return;
        const url=URL.createObjectURL(blob);
        blobUrls.push(url);
        el.src=url;
      }).catch(()=>{
        el.title="첨부 이미지를 열 수 없습니다. Drive 권한과 경로를 확인하세요.";
        el.alt=el.alt || "이미지 접근 불가";
        el.classList.add("missing");
      });
      continue;
    }
    const repairable = mode === "cloud" && !editing && ordinal >= 0;
    if (repairable && driveId && !driveTarget && !byId.get(driveId)?.linkOnly) {
      LinkRepair.bind(el, addr, ordinal, driveId);
      if (addr.startsWith("https://drive.google.com/open?")) {
        el.onclick = event => {
          event.preventDefault();
          CrossDrive.open(driveId, () => LinkRepair.open(el,addr,ordinal,driveId));
        };
      }
      continue;
    }
    if (!driveTarget && !el.hasAttribute("data-local") && /^(https?:|mailto:)/i.test(addr)) {
      el.target = "_blank";
      el.rel = "noopener noreferrer";
      const attachment=mode==="cloud" && byId.get(wikiRelations.driveId(addr));
      VideoPreview.attach(el,attachment);
      continue;
    }
    const fragment = addr.split("#").slice(1).join("#");
    const dest = driveTarget || (addr.startsWith("#") ? current : resolveFile(addr));
    const bound = !driveTarget && Knowledge.boundId(current, addr);
    if (!dest) {
      if (el.tagName === "IMG") el.alt = el.alt || "이미지 없음";
      el.removeAttribute("href");
      el.classList.add("missing");
      el.title = bound
        ? "원본이 삭제되었거나 접근할 수 없습니다. 같은 경로의 다른 파일에는 연결하지 않습니다."
        : "연결 폴더 안에서 대상을 찾을 수 없습니다.";
      if (repairable && !addr.startsWith("#")) LinkRepair.bind(el,addr,ordinal,bound);
      else if (bound) el.after(" (원본 접근 불가)");
      continue;
    }
    if (bound) {
      const candidate = resolvePath(addr);
      el.title = dest.path;
      if (candidate && candidate.id !== bound) {
        const note = document.createElement("small");
        note.className = "missing";
        note.textContent = " (기존 원본 유지)";
        note.title = el.title =
          "현재 경로의 파일과 다릅니다. 기존 연결 대상은 " + dest.path + "입니다.";
        el.after(note);
      }
    }
    if (el.tagName === "A" && isMD(dest)) {
      el.href = webUrl
        ? webUrl +
          (webUrl.includes("?") ? "&" : "?") +
          "doc=" +
          encodeURIComponent(dest.id)
        : "#";
      el.onclick = async (ev) => {
        ev.preventDefault();
        if (dest.id !== current.id) {
          const opened = await openDoc(dest);
          if (repairable && opened === false && n === paint && el.isConnected)
            LinkRepair.open(el,addr,ordinal,dest.id);
        }
        if (fragment && current.id === dest.id) {
          let heading = fragment;
          try {
            heading = decodeURIComponent(fragment);
          } catch {}
          Array.from(box.querySelectorAll("h1,h2,h3,h4,h5,h6"))
            .find((h) => tidy(h.textContent) === tidy(heading))
            ?.scrollIntoView();
        }
      };
    } else if (el.tagName === "IMG") {
      (async () => {
        const src =
          mode === "cloud"
            ? URL.createObjectURL(await (await Drive.media(dest.id)).blob())
            : URL.createObjectURL(await dest.handle.getFile());
        if (n !== paint) {
          if (src.startsWith("blob:")) URL.revokeObjectURL(src);
          return;
        }
        if (src.startsWith("blob:")) blobUrls.push(src);
        el.src = src;
      })().catch(() => (el.title = "첨부 이미지를 열 수 없습니다."));
    } else if (mode === "cloud") {
      el.href =
        "https://drive.google.com/open?id=" + encodeURIComponent(dest.id);
      el.target = "_blank";
      el.rel = "noopener noreferrer";
      VideoPreview.attach(el,dest);
    } else if (dest.handle) {
      el.href = "#";
      el.onclick = async (ev) => {
        ev.preventDefault();
        try {
          downloadBlob(await dest.handle.getFile(), dest.path.split("/").pop());
        } catch (e) {
          message(e.message);
        }
      };
    }
  }
}
function controls() {
  DraftHistory.sync();
  documentActions();
  if(!current)$("unlinkedChildren").hidden=true;
  if(busy || syncing)closeFolderMenu();
  const rename = $("renameFile");
  if (rename) {
    rename.hidden = !editing || mode!=="cloud";
    rename.previousElementSibling.hidden = !rename.hidden;
    rename.disabled = busy || syncing || stale;
  }
  $("writer").hidden = !editing;
  $("panes").classList.toggle("editing", editing);
  $("edit").textContent = editing ? "편집 닫기" : "편집";
  $("edit").disabled = busy || !current || (!canEdit && !editing);
  $("save").hidden = !editing;
  $("save").textContent = mode === "demo" ? "예시 반영" : "원본 저장";
  $("save").disabled = busy || !changed || stale || !canEdit;
  $("projects").disabled = busy;
  $("advanced").disabled = $("filter").disabled = mode === "pending" || !info && busy;
  $("readMode").hidden = !current || canEdit;
  Knowledge.updateLinkVisibility();
  $("signIn").disabled = busy;
  $("logout").disabled = busy;
  $("source").readOnly = busy;
  $("connect").hidden = Drive.enabled;
  $("connect").disabled = busy;
  $("build").disabled = busy || syncing || editing || Knowledge.building;
  $("projects").disabled ||= Knowledge.building;
  $("conflict").hidden = !stale;
  Editor.controlsForFolder();
  Rich.update();
}
function discard() {
  return !changed || confirm("저장하지 않은 수정 내용을 닫을까요?");
}
function reset(e, data, remember = true, folderId = "") {
  $("files").querySelector(".shared-folder")?.classList.remove("shared-folder");
  if(current?.id!==e.id || version!==data.version || base!==data.body)DraftHistory.clear();
  Editor.status();
  current = e;
  base = data.body;
  version = data.version;
  canEdit = data.editable !== false;
  editing = false;
  changed = false;
  stale = false;
  $("source").value = base;
  if ($("related").dataset.doc !== e.id) {
    $("related").open = false;
    $("related").dataset.doc = e.id;
  }
  showPath(e);
  if (mode === "cloud") {
    const next = documentUrl(e.id);
    if(folderId)history.replaceState({folder:folderId},"",folderUrl(folderId));
    else if (history.state?.folder || (history.state?.doc && history.state.doc !== e.id))
      history.pushState({ doc: e.id }, "", next);
    else history.replaceState({ doc: e.id }, "", next);
  }
  if (remember) Knowledge.remember(e, base, version, data.cached);
  else $("backlinks").replaceChildren();
  render(base);
  selectRow(e);
  controls();
  message(
    mode === "demo"
      ? "예시 문서 · 수정 내용은 이 탭에서만 유지됩니다."
      : "",
  );
}
async function read(e, known = "") {
  if (mode === "demo") return { body: e.body, version: "demo" };
  if (mode === "cloud") return Drive.read(e.id, known);
  const f = await e.handle.getFile();
  if (known === String(f.lastModified)) return { unchanged: true };
  return { body: await f.text(), version: String(f.lastModified) };
}
// Only foreground reads show progress.
function startDocumentLoading(entry) {
  const preview = $("preview");
  preview.setAttribute("aria-busy", "true");
  let row;
  const timer = setTimeout(() => {
    $("docLoading").hidden = false;
    $("docSkeleton").hidden = preview.hasChildNodes();
    if (entry) {
      row = $("files").querySelector('[data-doc-id="' + CSS.escape(entry.id) + '"]');
      row?.setAttribute("aria-busy", "true");
    }
  }, 160);
  return () => {
    clearTimeout(timer);
    row?.removeAttribute("aria-busy");
    preview.removeAttribute("aria-busy");
    $("docLoading").hidden = $("docSkeleton").hidden = true;
  };
}
async function openDoc(e, force = false) {
  if (busy || (!force && !discard())) return;
  const token = ++revision;
  busy = true;
  controls();
  const finishLoading = startDocumentLoading(e);
  try {
    const d = await Knowledge.openBody(e, force);
    if (token === revision) {
      reset(e, d);
      showDocumentPane();
      window.scrollTo(0, 0);
      return true;
    }
  } catch (err) {
    if (err.status === 412) stale = true;
    message(err.message);
    if (err.status === 403 || err.status === 404) return false;
  } finally {
    finishLoading();
    busy = false;
    controls();
  }
}
async function folderEntries(dir, prefix = "", out = []) {
  for await (const h of dir.values()) {
    const path = prefix + h.name;
    if (h.name.startsWith(".")) continue;
    if (h.kind === "directory") await folderEntries(h, path + "/", out);
    else out.push({ id: path, path, handle: h });
  }
  return out;
}
async function check() {
  if (!current || mode === "demo" || busy || stale || document.hidden || $("repairDialog").open) return;
  const token = revision,
    e = current;
  try {
    const next = await read(e, version);
    if (token !== revision || busy || $("repairDialog").open) return;
    if (next.editable !== undefined) {
      canEdit = next.editable;
      controls();
    }
    if (next.unchanged) return;
    if (next.body === base && !(editing && changed)) {
      if (version !== next.version) Knowledge.remember(e, base, next.version);
      version = next.version;
      return;
    }
    if (editing && changed) {
      stale = true;
      controls();
      return;
    }
    const keep = editing, view = $("panes").dataset.view;
    reset(e, next);
    editing = keep;
    controls();
    if (keep && view === "rich") await Rich.show();
    if (keep && view === "preview") Rich.preview();
    message("원본 변경 사항을 반영했습니다.");
  } catch (err) {
    if (token === revision) {
      if ([403, 404].includes(err.status) && !changed && mode === "cloud") {
        await invalidateAccess(e);
      } else message(err.message);
    }
  }
}
async function save() {
  if (!current || !editing || busy || stale || !changed || !canEdit) return;
  ++revision;
  busy = true;
  controls();
  const text = base.includes("\r\n") ? $("source").value.replace(/\n/g,"\r\n") : $("source").value;
  try {
    if (mode === "demo") current.body = text;
    if (mode === "local") {
      if (
        (await current.handle.requestPermission({ mode: "readwrite" })) !==
        "granted"
      )
        throw Error("저장하려면 파일 쓰기 권한이 필요합니다.");
      const stream = await current.handle.createWritable({ mode: "exclusive" });
      try {
        if ((await read(current)).body !== base) {
          stale = true;
          throw Error("원본이 변경되었습니다.");
        }
        await stream.write(text);
        await stream.close();
      } catch (e) {
        await stream.abort().catch(() => {});
        throw e;
      }
    }
    if (mode === "cloud") {
      const result = await Drive.update(current.id, version, text);
      version = result.version;
    }
    base = text;
    Editor.status();
    changed = false;
    Knowledge.remember(current, text, version);
    editing = false;
    render(text);
    message(
      mode === "demo"
        ? "예시에 반영했습니다. 새로고침하면 초기화됩니다."
        : "원본 Markdown을 저장했습니다.",
    );
  } catch (err) {
    if(err.status===412)stale=true;
    else Editor.status(err.message+" 작성본은 편집기에 남아 있습니다.",true);
    message(err.message);
  } finally {
    busy = false;
    controls();
  }
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$("save").onclick = save;
$("edit").onclick = () => {
  if(busy)return;
  if(!editing)return Editor.start();
  if(!discard())return;
  editing=changed=stale=false;
  Editor.status();
  $("source").value=base;
  render(base);
  controls();
  check();
};
$("source").oninput = (event,rich) => {
  DraftHistory.record(event,rich);
  clearTimeout(childTimer);childTimer=setTimeout(showChildren,150);
  changed = $("source").value !== base.replace(/\r\n?/g,"\n");
  controls();
};
$("reload").onclick = async () => {
  if(busy || !current || !discard())return;
  busy=true;revision++;controls();
  try{reset(current,await read(current))}
  catch(e){Editor.status(e.message,true)}
  finally{busy=false;controls()}
};
window.addEventListener("keydown", (e) => {
  if (editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    save();
  }
});
window.addEventListener("beforeunload", (e) => {
  if (changed) {
    e.preventDefault();
    e.returnValue = "";
  }
});
