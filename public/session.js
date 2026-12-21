let savedDriveIds = [], pickerMode = "list", choice = null, savingChoice = false, pendingLink = null;
const selectedProjects = () => projectList.filter(item => savedDriveIds.includes(item.id));
let project = "",
  projectList = [],
  info = null,
  cursor = "",
  activeFilters = null,
  searchNumber = 0;
let webUrl = "",
  initialFile = "",
  syncing = false;
async function login(automatic = false) {
  if (busy) return;
  const reconnect = !!Drive.user;
  try {
    $("signIn").disabled = true;
    await Drive.login(automatic);
    if (!Drive.active) return;
    $("account").textContent = Drive.user.email;
    $("logout").hidden = false;
    $("gateStatus").textContent =
      "접근 가능한 공유 드라이브를 확인하고 있습니다…";
    const [drives, prefs] = await Promise.all([
      Drive.projects(), Drive.enabled ? Drive.preferences() : {ids:[]}
    ]);
    projectList = drives;
    savedDriveIds = prefs.ids;
    const select = $("projects");
    const counts = new Map();
    for (const item of projectList) counts.set(item.name,(counts.get(item.name)||0)+1);
    for (const item of projectList)
      item.label = counts.get(item.name)>1 ? item.name+" · "+item.id.slice(-6) : item.name;
    select.hidden = !Drive.enabled;
    if (!Drive.active) return;
    if (reconnect && mode === "cloud" && !projectList.some(e => e.id === project)) {
      if(changed) throw Error("현재 드라이브에 대한 접근 권한이 없습니다. 같은 계정으로 다시 연결하세요.");
      resetProjectView();
    }
    document.body.classList.remove("locked","restoring");
    if (!Drive.enabled) {
      if (!current) {
        entries = demoDocs;
        indexFiles();
        homeDoc = entries[0];
        await Knowledge.init();
        reset(homeDoc, { body: homeDoc.body, version: "demo" });
      }
      return;
    }
    if (
      reconnect &&
      mode === "cloud" &&
      projectList.some((e) => e.id === project)
    ) {
      select.value = project;
      if (!changed) await connect(project);
      else await check();
      return;
    }
    const params = new URLSearchParams(location.search);
    const linked = projectList.find(e => e.id === params.get("project"));
    const first = selectedProjects()[0];
    if(!linked && params.has("folder") && params.has("project")){
      showWelcome();
      $("welcomeTitle").textContent="공유받은 폴더를 열 수 없습니다.";
      $("welcomeText").textContent="현재 계정의 공유 드라이브 접근 권한과 링크를 확인하세요.";
      return;
    }
    if (linked && !savedDriveIds.includes(linked.id)) {
      showWelcome({item:linked, doc:params.get("doc") || ""});
      return;
    }
    if (!first) return showWelcome();
    initialFile = linked ? params.get("doc") || "" : "";
    await connect((linked || first).id);
  } catch (err) {
    Drive.expire();
    if (automatic && err.reason === "signedOut")
      $("signIn").textContent = "Google 계정으로 로그인";
    $("gateStatus").textContent = err.message;
  } finally {
    $("signIn").disabled = !window.google?.accounts?.oauth2;
  }
}
const collator = new Intl.Collator("ko");
const progress = (text) => {
  $("progress").textContent = text;
};
let lastSync = 0;
function syncDisplay(state, label, detail = "") {
  $("count").removeAttribute("title");
  $("syncLabel").dataset.state = state;
  $("syncLabel").textContent = label;
  $("count").textContent = detail;
  $("build").setAttribute("aria-busy", String(state === "working"));
}
function syncTime() {
  if (!lastSync || $("syncLabel").dataset.state !== "ok") return;
  const minutes = Math.floor((Date.now() - lastSync) / 60000);
  const ago = minutes < 1 ? "방금 전" : minutes < 60 ? minutes + "분 전" :
    new Date(lastSync).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  $("count").textContent = Knowledge.total.toLocaleString() + "개 · " + ago;
  $("count").title = new Date(lastSync).toLocaleString("ko-KR");
}
setInterval(syncTime, 15000);
function syncError(reason) {
  syncDisplay("error", "동기화 확인 필요", "↻ 다시 시도");
  message(reason);
}
async function finishSync(build, manual = false) {
  if (info?.basic) {
    lastSync = Date.now();
    syncDisplay("ok", "기본 보기");
    $("syncLabel").title = "열어 본 문서의 연결 정보를 표시합니다.";
    if (info.indexConflict) message("공용 색인을 하나로 확인할 수 없어 기본 보기로 열었습니다.");
    else if (info.homeSetting && !homeDoc) message("설정한 홈 문서를 찾을 수 없습니다. wiki.home을 확인하세요.");
    else if (manual || $("status").textContent.startsWith("문서 연결 정보 갱신 지연") ||
        $("status").textContent.startsWith("공용 색인을 하나로")) message("");
    syncTime();
    return;
  }
  if (Knowledge.centralized) {
    const result = await Knowledge.refreshCentral(manual);
    if (result === null) return;
    lastSync = Date.now();
    const coverage=Knowledge.coverage;
    syncDisplay("ok", result ? "목록 동기화 완료" : coverage.complete ? "동기화 완료" :
      "연결 정보 "+coverage.count.toLocaleString()+"/"+coverage.total.toLocaleString());
    syncTime();
    $("syncLabel").title = Knowledge.centralUpdated
      ? "공유 연결 정보 업데이트 " + new Date(Knowledge.centralUpdated).toLocaleString("ko-KR") : "";
    if (info?.homeSetting && !homeDoc) message("설정한 홈 문서를 찾을 수 없습니다. wiki.home을 확인하세요.");
    else if (result) message(result);
    else if (manual || $("status").textContent.startsWith("문서 연결 정보 갱신 지연")) message("");
    return;
  }
  if (!build && !Knowledge.complete && $("syncLabel").dataset.state === "error") return;
  if (build) {
    const result = await Knowledge.build(manual);
    if (!result) return;
    if (result.failed) return syncError("문서 " + result.failed.toLocaleString() + "개를 불러오지 못했습니다.");
    if (result.invalid) message("속성 형식을 확인할 문서 " + result.invalid + "개");
    else if (manual && Knowledge.total) message("");
  }
  lastSync = Date.now();
  syncDisplay("ok", Knowledge.complete ? "동기화 완료" : "목록 동기화 완료");
  syncTime();
}
const cacheKey = (id) => "files:v4:" + Drive.user.sub + ":" + id;
const nextPaint = () =>
  new Promise((done) => {
    if (document.hidden) done();
    else requestAnimationFrame(() => setTimeout(done, 0));
  });
function relationKey() {
  return "relations:v2:" + Drive.user.sub + ":" + project;
}
function chooseHome(docs) {
  if (info?.homeSetting) return info.home;
  return docs[0];
}
function installList(index) {
  entries = index.sort((a, b) => collator.compare(a.path, b.path));
  const docs = entries.filter(isMD);
  homeDoc = chooseHome(docs);
  indexFiles();
  $("emptyDrive").hidden = !!docs.length || !info;
  $("openDrive").href = "https://drive.google.com/drive/folders/" + encodeURIComponent(project);
  return docs;
}
async function saveList() {
  const snapshot = { rows: info.rows, cursor, home: homeDoc?.id };
  try {
    await Knowledge.cache(snapshot, cacheKey(project));
  } catch {
    message("목록 캐시를 저장하지 못했습니다. 다음 접속 때 다시 조회합니다.");
  }
}
async function invalidateAccess(e) {
  const keys = [cacheKey(project), relationKey()];
  if (e) keys.push(Knowledge.bodyKey(e));
  Drive.expire();
  $("gateStatus").textContent =
    "Drive 접근 권한이 변경되었습니다. 다시 로그인하세요.";
  await Knowledge.forget(keys).catch(() => {});
  if (wikiConfig.serverSession) {
    try { await Drive.logout(); }
    catch { return; }
  }
  location.reload();
}

function showProject(id) {
  const item = projectList.find(entry => entry.id === id);
  const label = item?.label || "공유 드라이브 선택";
  $("projects").value = id;
  $("projectName").textContent = label;
  $("projects").title = label;
  $("projects").setAttribute("aria-label", "공유 드라이브 선택, " + label);
}
function resetProjectView() {
  Editor.dismissNotice();
  DraftHistory.clear();
  $("repairDialog").close();
  Editor.status();
  revision++;
  searchNumber++;
  paint++;
  blobUrls.forEach(URL.revokeObjectURL);
  blobUrls = [];
  entries = [];
  current = homeDoc = info = activeFilters = null;
  cursor = base = version = "";
  changed = editing = stale = canEdit = false;
  indexFiles();
  branchState.clear();
  $("preview").replaceChildren();
  $("path").textContent = $("source").value = $("filter").value = "";
  $("syncLabel").removeAttribute("title");
  showChildren();
  $("backlinks").replaceChildren();
  $("backCount").textContent = "이 문서를 참조하는 문서";
  $("related").open = false;
  $("results").hidden = true;
  $("emptyDrive").hidden = true;
  $("files").replaceChildren();
  $("searchDialog").close();
  $("map").close();
  window.scrollTo(0,0);
}
async function connect(requested = project, jump = null) {
  if (busy || !discard()) {
    $("projects").value = project;
    return;
  }
  const params=new URLSearchParams(location.search);
  const folderId=requested && params.get("project")===requested && !params.get("doc") && !jump?.id
    ? params.get("folder") || "" : "";
  const direct = jump?.id || initialFile || (requested === project && !folderId ? current?.id : "");
  if (requested) {
    if (!projectList.some(item=>item.id===requested)) return;
    pendingLink = null;
    document.body.classList.remove("no-project");
    $("driveWelcome").hidden = true;
    showProject(requested);
    if (requested !== project) resetProjectView();
  }
  const initial = !current;
  let restored = false,
    cachedPage = false,
    installed = false,
    failed = false,
    updateMissing = false;
  busy = true;
  controls();
  syncDisplay("working", "문서 목록 확인 중…");
  $("graph").disabled = true;
  message(requested ? "문서 접근 권한 확인 중…" : "폴더를 여는 중…");
  const finishLoading = startDocumentLoading();
  try {
    let index, nextInfo, nextCursor, dir;
    if (jump) {
      nextInfo = jump.view;
      index = nextInfo.entries;
      nextCursor = jump.cursor;
    } else if (requested) {
      let cached = await Knowledge.cache(null, cacheKey(requested)).catch(
        () => null,
      );
      restored =
        initial &&
        !folderId && Array.isArray(cached?.rows) &&
        !!cached.cursor &&
        cached.rows.length > 0;
      progress(restored ? "저장된 목록 여는 중…" : "Drive 목록 준비 중…");
      const refreshed = restored
        ? cached
        : await Drive.refresh(requested, cached, progress);
      nextInfo = await Drive.wiki(requested, refreshed.rows);
      index = nextInfo.entries;
      nextCursor = refreshed.cursor;
    } else {
      if (!window.showDirectoryPicker)
        throw Error("Chrome 또는 Edge에서 폴더를 연결하세요.");
      dir = await showDirectoryPicker({ mode: "read" });
      index = await folderEntries(dir);
      if (!index.some(isMD))
        throw Error("Markdown 문서가 없습니다.");
    }
    $("preview").inert = false;
    revision++;
    searchNumber++;
    activeFilters = null;
    initialFile = "";
    if (!requested || requested !== project) branchState.clear();
    project = requested;
    info = nextInfo;
    cursor = nextCursor;
    mode = requested ? "cloud" : "local";
    webUrl = requested
      ? location.origin +
        location.pathname +
        "?project=" +
        encodeURIComponent(project)
      : "";
    current = null;
    changed = editing = stale = false;
    base = "";
    $("source").value = "";

    $("filter").value = "";
    $("searchDialog").close();
    $("files").replaceChildren();
    const docs = installList(index);
    await Knowledge.prepareBindings();
    installed = true;
    const first = docs.find((e) => e.id === direct) || homeDoc;
    $("preview").replaceChildren();
    $("path").textContent = "";
    if (requested && !restored) void saveList();
    if (first) {
      progress("문서와 링크 여는 중…");
      if (restored) files();
      const data = jump && first.id === jump.id ? jump.data : await Knowledge.openBody(first);
      cachedPage = !!data.cached;
      reset(first, data, false, folderId);
    } else {
      files();
      message(emptyMessage());
    }
  } catch (err) {
    initialFile = "";
    if (requested && !installed) {
      resetProjectView();
      project = requested;
      mode = "pending";
      webUrl = location.pathname + "?project=" + encodeURIComponent(requested);
      history.replaceState({project},"",webUrl);
      $("path").textContent = "드라이브를 열 수 없습니다.";
      $("preview").textContent = err.message;
    }
    failed = true;
    if (!requested) $("gateStatus").textContent = err.name==="AbortError" ? "폴더 선택을 취소했습니다." : err.message;
    if (err.name !== "AbortError") syncError(err.message);
    else syncDisplay("idle", "폴더 연결 대기");
    if (initial && !current && mode !== "pending") {
      $("preview").replaceChildren();
      $("path").textContent = "";
      $("preview").inert = false;
    }
    if (installed) {
      if (!current && webUrl) history.replaceState({project},"",webUrl);
      files();
    }

  } finally {
    finishLoading();
    if (installed) {
      progress("문서 연결 확인 중…");
      await nextPaint();
      try {
        updateMissing = await Knowledge.init();
        if (current) Knowledge.remember(current, base, version, cachedPage);
      } catch (err) {
        failed = true;
        syncError(err.message);
      }
    }
    busy = false;
    controls();
    progress("");
    $("graph").disabled = !current;
    if(installed && folderId){
      history.replaceState({folder:folderId},"",folderUrl(folderId));
      revealFolder(folderId);
    }
  }
  if (failed || !installed) return;
  if (restored) {
    void sync(true, updateMissing);
  } else {
    syncing = true;
    controls();
    try {
      await finishSync(updateMissing);
    } catch (err) {
      syncError(err.message);
    } finally {
      syncing = false;
      controls();
    }
  }
}
async function sync(validating = false, missing = false, manual = false) {
  if (savingChoice || $("crossDrive")?.open || busy || syncing || editing || Knowledge.building || $("repairDialog").open ||
      (!manual && !validating && document.hidden)) return;
  if (mode !== "cloud") {
    if (manual && Drive.enabled) return connect($("projects").value);
    if (manual) await finishSync(true, true).catch((err) => syncError(err.message));
    return;
  }
  const previous = cursor, original = info;
  syncing = true;
  controls();
  if (manual || validating) syncDisplay("working", "변경 사항 확인 중…");
  try {
    const result = await Drive.refresh(project, {
      rows: info.rows, cursor: previous,
    }, manual ? progress : undefined);
    if (info !== original || previous !== cursor || $("repairDialog").open) return;
    if (busy || editing) {
      if (manual || validating) syncDisplay("idle", "다음 동기화 대기 중");
      return;
    }
    let updateMissing = missing;
    if (result.dirty || manual || (!current && homeDoc)) {
      busy = true;
      controls();
      try {
        if (result.dirty) {
          syncDisplay("working", "변경 사항 반영 중…");
          const next = await Drive.wiki(project, result.rows, info);
          await Knowledge.dropRevoked(next.entries);
          info = next;
          installList(info.entries);
        }
        revision++;
        const live = byId.get(current?.id);
        if (!live || !isMD(live)) {
          current = null;
          base = "";
          $("source").value = "";
          $("path").textContent = "";
          $("preview").replaceChildren();
          if (homeDoc) {
            const finishLoading = startDocumentLoading(homeDoc);
            try {
              reset(homeDoc, await read(homeDoc), !result.dirty);
            } finally {
              finishLoading();
            }
          } else message(emptyMessage());
        } else {
          const updated = manual || live.version !== version ? await read(live, version) : null;
          const scroll = window.scrollY;
          if(updated?.editable!==undefined)canEdit=updated.editable;
          if (updated && !updated.unchanged) {
            reset(live, updated, !result.dirty);
          } else if (live.path !== current.path) {
            reset(live, { body: base, version, editable: canEdit }, false);
          } else if (result.dirty) {
            current = live;
            showPath(live);
            render(base);
          }
          window.scrollTo(0, scroll);
        }
        $("graph").disabled = !current;
        if (result.dirty) {
          updateMissing = await Knowledge.init();
          if (current) Knowledge.remember(current, base, version);
          files();
        }
      } finally {
        busy = false;
        controls();
      }
    }
    if (result.dirty || result.cursor !== cursor) {
      cursor = result.cursor;
      void saveList();
    }
    progress("");
    await finishSync(manual || updateMissing, manual);
  } catch (err) {
    if (info !== original) return;
    if ([403, 404].includes(err.status) && !changed)
      await invalidateAccess(current);
    else syncError(err.message);
  } finally {
    syncing = false;
    controls();
    if (manual || validating) progress("");
  }
}
$("build").onclick = () => sync(false, false, true);
function clearSearch() {
  searchNumber++;
  activeFilters = null;
  $("filter").value = "";
  files();
  $("files").scrollTop = 0;
}
$("clearSearch").onclick = clearSearch;
$("filter").oninput = () => {
  files();
  $("files").scrollTop = 0;
};
function updateInputs() {
  $("propertyValue").disabled = !$("propertyKey").value;
  $("queryLink").disabled = $("orphan").checked;
}
$("propertyKey").onchange = updateInputs;
$("orphan").onchange = updateInputs;
$("advanced").onclick = () => {
  const filters = activeFilters || {};
  const options = Knowledge.searchOptions();
  $("queryTitle").value = $("filter").value;
  $("driveField").hidden = mode !== "cloud";
  $("queryBody").value = filters.body || "";
  $("queryFolder").value = filters.folder || "";
  $("driveFilters").hidden = mode !== "cloud";
  $("driveDate").value = filters.dateField || "modifiedTime";
  $("driveFrom").value = filters.from || "";
  $("driveTo").value = filters.to || "";
  $("driveAuthor").value = filters.modifier || "";
  const folders = new Set();
  for (const e of entries) {
    if (!isMD(e)) continue;
    const parts = e.path.split("/");
    parts.pop();
    while (parts.length) {
      const folder = parts.join("/");
      if (folders.has(folder)) break;
      folders.add(folder);
      parts.pop();
    }
  }
  $("folderOptions").replaceChildren(
    ...[...folders].sort(collator.compare).map((name) => new Option(name, name)),
  );
  $("propertyKey").replaceChildren(
    new Option("선택 안 함", ""),
    ...options.keys.map((key) => new Option(key, key)),
  );
  $("propertyKey").value = filters.key || "";
  $("propertyValue").value = filters.value || "";
  $("queryLink").value = filters.link || "";
  $("orphan").disabled = !options.complete;
  $("orphan").checked = options.complete && !!filters.orphan;
  $("coverage").textContent = info?.basic ? "공유 색인이 없어 열어 본 문서의 속성과 연결만 검색합니다." : options.complete
    ? "전체 문서의 속성과 연결을 검색합니다."
    : "새로 수정된 문서는 연결 정보가 갱신된 뒤 검색 결과에 포함됩니다.";
  $("extraFilters").open = !!(filters.key || filters.link || filters.orphan || filters.modifier || filters.dateField);
  $("searchNotice").textContent = "";
  updateInputs();
  $("searchDialog").showModal();
};
$("closeSearch").onclick = () => $("searchDialog").close();
$("searchDialog").onclose = () => {
  searchNumber++;
  $("applySearch").disabled = false;
};
$("resetForm").onclick = () => {
  searchNumber++;
  $("searchForm").reset();
  $("searchNotice").textContent = "";
  $("applySearch").disabled = false;
  updateInputs();
  $("queryTitle").focus();
};
$("searchForm").onsubmit = async (event) => {
  event.preventDefault();
  const id = ++searchNumber;
  const title = $("queryTitle").value.trim();
  const filters = {
    body: mode === "cloud" ? $("queryBody").value.trim() : "",
    folder: $("queryFolder").value.trim(),
    key: $("propertyKey").value,
    value: $("propertyKey").value ? $("propertyValue").value.trim() : "",
    link: $("orphan").checked ? "" : $("queryLink").value.trim(),
    orphan: $("orphan").checked,
  };
  try {
    if (mode === "cloud") {
      filters.modifier = $("driveAuthor").value.trim();
      filters.from = $("driveFrom").value;
      filters.to = $("driveTo").value;
      if (filters.from && filters.to && filters.from > filters.to)
        throw Error("종료일은 시작일과 같거나 더 늦어야 합니다.");
      if (filters.from || filters.to) filters.dateField = $("driveDate").value;
    }
    if (filters.body) {
      $("applySearch").disabled = true;
      $("searchNotice").textContent = "문서 내용을 검색하는 중…";
      filters.hits = await Drive.search(project, filters.body);
      if (id !== searchNumber || !$("searchDialog").open) return;
    }
    activeFilters = Object.values(filters).some(Boolean) ? filters : null;
    $("filter").value = title;
    $("searchDialog").close();
    files();
    $("files").scrollTop = 0;
  } catch (err) {
    if (id === searchNumber) $("searchNotice").textContent = err.message;
  } finally {
    if (id === searchNumber) $("applySearch").disabled = false;
  }
};
$("signIn").onclick = () => login();
async function signOut() {
  if (busy) return;
  if (wikiConfig.serverSession && !confirm(
    "로그아웃하면 이 계정의 Google 앱 연결을 해제합니다. 다른 기기에서도 위키에 다시 로그인해야 하고, 다음 로그인 때 Drive 권한 동의가 필요합니다. 계속할까요?"
  )) return;
  if (!discard()) return;
  busy = true;
  changed = false;
  try {
    const { revoked } = await Drive.logout({ revoke: wikiConfig.serverSession });
    if (wikiConfig.serverSession && !revoked)
      alert("이 브라우저에서 로그아웃했지만 Google 권한 철회를 확인하지 못했습니다. Google 계정의 ‘서드 파티 앱 및 서비스 연결’에서 " + brandName + " 연결을 삭제해 주세요.\nhttps://myaccount.google.com/connections");
    location.replace(location.pathname);
  } catch (err) {
    busy = false;
    if (err.reason === "account") {
      alert("다른 탭에서 로그인 계정이 변경되어 Google 권한을 철회하지 않았습니다. Google 계정의 앱 연결을 확인해 주세요.");
      location.reload();
      return;
    }
    $("gateStatus").textContent = "로그아웃을 완료하지 못했습니다. 연결을 확인하고 다시 시도하세요.";
    $("signIn").textContent = "로그아웃 다시 시도";
    $("signIn").onclick = signOut;
  }
}
$("logout").onclick = signOut;
$("connect").onclick = () => connect();
const projectMenu = $("projectMenu");
function positionProjectMenu() {
  if (!projectMenu.open) return;
  const box = $("projects").getBoundingClientRect();
  projectMenu.style.left = Math.max(12,Math.min(box.left,innerWidth-projectMenu.offsetWidth-12))+"px";
  projectMenu.style.top = Math.round(box.bottom + 8)+"px";
}
function showWelcome(link = null) {
  resetProjectView();
  project = webUrl = initialFile = "";
  mode = "pending";
  showProject("");
  pendingLink = link;
  document.body.classList.add("no-project");
  $("driveWelcome").hidden = false;
  const folderLink=link && !link.doc && new URLSearchParams(location.search).has("folder");
  $("welcomeTitle").textContent = folderLink ? "공유받은 폴더를 열까요?" : link ? "공유받은 문서를 열까요?" : "첫 공유 드라이브를 추가하세요";
  $("welcomeText").textContent = link ? "‘"+link.item.label+"’ 드라이브를 이번만 열거나 내 목록에 추가할 수 있습니다."
    : "위키에서 자주 쓰는 드라이브만 골라 보세요.\n선택한 목록은 내 Google 계정에 저장됩니다.";
  $("welcomeAdd").textContent = link ? "열기 방법 선택" : "＋ 공유 드라이브 추가";
  $("welcomeList").hidden = !link;
  controls();
  if (link) CrossDrive.direct(link);
}
function displayProjects() {
  const adding = pickerMode === "add", listing = pickerMode === "list";
  const query = tidy($("projectSearch").value.trim());
  const items = adding ? projectList.filter(item=>!savedDriveIds.includes(item.id)) : selectedProjects();
  const matches = items.filter(item=>tidy(item.label).includes(query));
  $("projectTitle").textContent = adding ? "공유 드라이브 추가" : listing ? "내 공유 드라이브" : "내 목록 관리";
  $("projectCount").textContent = matches.length.toLocaleString("ko-KR");
  $("noProjects").hidden = !!matches.length || !!choice;
  $("noProjects").textContent = query ? "검색 결과가 없습니다." : !adding ? "추가한 드라이브가 없습니다."
    : projectList.length ? "모든 공유 드라이브를 추가했습니다." : "접근 가능한 공유 드라이브가 없습니다.";
  $("pickerFilter").hidden = !!choice || !items.length;
  $("projectCount").hidden = !!choice;
  $("addDrive").hidden = !listing;
  $("manageDrives").hidden = !listing || !items.length;
  $("backDrives").hidden = listing;
  $("backDrives").textContent = choice ? "← 뒤로" : "← 내 목록";
  $("projectConfirm").hidden = !choice;
  const list = $("projectOptions");
  list.hidden = !!choice;
  list.replaceChildren();
  if (choice) {
    $("choiceName").textContent = choice.label;
    $("choiceText").textContent = adding
      ? "내 Google 계정의 위키 목록에 추가합니다. Google Drive에서 허용된 범위 안에서 문서를 읽고 편집할 수 있습니다."
      : "내 위키 목록에서만 빠집니다. 원본 파일과 공유 권한은 그대로 유지됩니다.";
    $("saveChoice").textContent = adding ? "추가하고 열기" : "목록에서 빼기";
    return;
  }
  for (const item of matches) {
    const button = document.createElement("button");
    button.type = "button";
    button.value = item.id;
    button.append($("projects").querySelector(".drive-mark").cloneNode(true),document.createTextNode(item.label));
    if (!listing) {
      const action = document.createElement("span");
      action.className = "action-label";
      action.textContent = adding ? "＋ 추가" : "빼기";
      button.append(action);
    } else if (item.id === project) button.setAttribute("aria-current","true");
    button.onclick = () => {
      if (!listing) return openPicker(pickerMode,item);
      projectMenu.close();
      if (item.id !== project || !info) connect(item.id);
    };
    list.append(button);
  }
  list.scrollTop = 0;
}
function openPicker(next = "list", item = null) {
  if (savingChoice) return;
  if (!projectMenu.open || pickerMode !== next) $("projectSearch").value = "";
  pickerMode = next;
  choice = item;
  $("projectError").hidden = true;
  displayProjects();
  $("projects").setAttribute("aria-expanded","true");
  if (!projectMenu.open) projectMenu.showModal();
  positionProjectMenu();
  const focus = choice ? "saveChoice" : !$("pickerFilter").hidden ? "projectSearch" : next==="list" ? "addDrive" : "backDrives";
  $(focus).focus({preventScroll:true});
  const active = $("projectOptions").querySelector("[aria-current]");
  if (active) $("projectOptions").scrollTop = active.offsetTop - $("projectOptions").offsetTop - 40;
}
$("welcomeAdd").onclick = () => pendingLink ? CrossDrive.direct(pendingLink) : openPicker("add");
$("projects").onclick = $("welcomeList").onclick = () => openPicker();
$("addDrive").onclick = () => openPicker("add");
$("manageDrives").onclick = () => openPicker("manage");
$("backDrives").onclick = () => openPicker(choice ? pickerMode : "list");
$("saveChoice").onclick = async () => {
  if (savingChoice || !choice) return;
  const id = choice.id, adding = pickerMode === "add";
  const error = $("projectError");
  error.hidden = true;
  if (busy || syncing || Knowledge.building || (changed && (adding || id===project))) {
    error.textContent = changed ? "먼저 편집 중인 문서를 저장하거나 편집을 취소해 주세요." : "진행 중인 작업이 끝나면 다시 시도해 주세요.";
    error.hidden = false;
    return;
  }
  savingChoice = true;
  for (const name of ["saveChoice","backDrives","closeProjects"]) $(name).disabled = true;
  $("saveChoice").textContent = "저장 중…";
  try {
    const ids = await Drive.setPreference(id,adding);
    if (!Drive.active) return;
    savedDriveIds = ids;
    projectMenu.close();
  } catch (err) {
    error.textContent = "목록을 저장하지 못했습니다. " + err.message;
    error.hidden = false;
    return;
  } finally {
    savingChoice = false;
    for (const name of ["saveChoice","backDrives","closeProjects"]) $(name).disabled = false;
    $("saveChoice").textContent = adding ? "추가하고 열기" : "목록에서 빼기";
  }
  if (adding) {
    initialFile = pendingLink?.item.id === id ? pendingLink.doc : "";
    await connect(id);
  } else if (id === project) {
    history.replaceState({}, "", location.pathname);
    const first = selectedProjects()[0];
    if (first) await connect(first.id);
    else showWelcome();
  }
};
projectMenu.oncancel = event => { if (savingChoice) event.preventDefault(); };
window.addEventListener("resize",positionProjectMenu);
$("closeProjects").onclick = () => projectMenu.close();
projectMenu.onclose = () => $("projects").setAttribute("aria-expanded","false");
projectMenu.onclick = event => {
  if (savingChoice || event.target !== projectMenu) return;
  const r = projectMenu.getBoundingClientRect();
  if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
    projectMenu.close();
};
$("projectSearch").oninput = displayProjects;
projectMenu.onkeydown = event => {
  if (choice || event.isComposing) return;
  const list = $("projectOptions");
  if (event.key === "Enter" && event.target === $("projectSearch")) {
    event.preventDefault();
    list.firstElementChild?.click();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const button = event.target.closest("#projectOptions button");
    if (event.key === "ArrowDown") (button?.nextElementSibling || list.firstElementChild)?.focus();
    else (button ? button.previousElementSibling || $("projectSearch") : list.lastElementChild)?.focus();
  }
};
$("home").onclick = async () => {
  if (!project && Drive.enabled) return openPicker();
  if (!homeDoc) return message(info?.homeSetting ? "설정한 홈 문서를 찾을 수 없습니다." : "열 수 있는 문서가 없습니다.");
  if (await openDoc(homeDoc)) {
    branchState.clear();
    clearSearch();
  }
};
window.addEventListener("popstate", () => {
  if (!busy) $("repairDialog").close();
  if (!savingChoice) $("crossDrive")?.close();
  if (mode !== "cloud" && mode !== "pending") return;
  const params = new URLSearchParams(location.search);
  const requested = params.get("project");
  if (savingChoice || busy || !discard()) {
    if (current)
      history.pushState(
        { doc: current.id },
        "",
        webUrl + "&doc=" + encodeURIComponent(current.id),
      );
    return;
  }
  changed = false;
  if (requested !== project && projectList.some((p) => p.id === requested)) {
    if (!savedDriveIds.includes(requested)) {
      showWelcome({item:projectList.find(p=>p.id===requested),doc:params.get("doc") || ""});
      return;
    }
    initialFile = params.get("doc");
    $("projects").value = requested;
    connect(requested);
    return;
  }
  if(requested===project && params.get("folder") && !params.get("doc")){
    connect(requested);
    return;
  }
  const entry = entries.find((e) => e.id === params.get("doc"));
  if (entry && isMD(entry)) openDoc(entry, true);
});
if (!wikiConfig.clientId || !wikiConfig.serverSession) document.body.classList.remove("restoring");
if (!wikiConfig.clientId) {
  document.body.classList.add("desktop-mode");
  $("signIn").hidden = true;
  $("desktopActions").hidden = false;
  document.querySelector("#gate h1 + p").textContent="내 폴더의 Markdown 문서를 위키로 읽고 편집하세요.";
  document.querySelector("#gate .scope-note").hidden=true;
  $("gateStatus").textContent="Chrome 또는 Edge에서 사용할 수 있습니다. 파일을 저장할 때 쓰기 권한을 요청합니다.";
  $("openFolder").onclick=async()=>{
    $("gateStatus").textContent="폴더를 선택하세요.";
    await connect("");
    if (current) document.body.classList.remove("locked");
  };
  $("tryDemo").onclick=async()=>{
    if (busy) return;
    entries=demoDocs;
    indexFiles();
    homeDoc=entries[0];
    await Knowledge.init();
    reset(homeDoc,{body:homeDoc.body,version:"demo"});
    files();
    syncDisplay("ok","예시 문서");
    document.body.classList.remove("locked");
  };
}
window.addEventListener("pageshow", (event) => {
  if (event.persisted && wikiConfig.serverSession) {
    location.reload();
    return;
  }
  Drive.resume().catch(() => {});
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) Drive.resume().catch(() => {});
});
if (wikiConfig.clientId) {
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  $("signIn").disabled = true;
  const restore = wikiConfig.serverSession
    ? login(true).finally(()=>document.body.classList.remove("restoring"))
    : Promise.resolve();
  script.onload = async () => {
    await restore;
    if (!wikiConfig.serverSession)
      $("gateStatus").textContent = wikiConfig.domain ? wikiConfig.domain + " 계정 전용" : "Google 계정으로 로그인하세요.";
    if (!Drive.active) $("signIn").disabled = false;
  };
  script.onerror = async () => {
    await restore;
    if (!Drive.active)
      $("gateStatus").textContent = "Google 로그인 모듈을 불러오지 못했습니다.";
  };
  document.head.append(script);
}
async function poll() {
  if (Drive.active || mode==="local") await check();
  setTimeout(poll, mode === "cloud" ? 30000 : 3000);
}
poll();
setInterval(() => {
  if (Drive.active) sync();
}, 90000);
function emptyMessage() {
  if (webUrl) history.replaceState({}, "", webUrl);
  $("graph").disabled = true;
  $("backlinks").replaceChildren();
  $("backCount").textContent = "이 문서를 참조하는 문서";
  if (info?.homeSetting && !homeDoc) return "설정한 홈 문서를 찾을 수 없습니다. wiki.home을 확인하세요.";
  return "이 폴더에 열람 가능한 Markdown 문서가 없습니다.";
}
$("imageFile").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  await uploadImage(file);
};
async function uploadImage(file) {
  if (!file || busy || !editing || stale || mode !== "cloud" || !canEdit) return;
  if (
    !/^image\/(png|jpeg|gif|webp)$/.test(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    return Editor.status("5MB 이하 PNG, JPEG, GIF, WebP 이미지를 선택하세요.",true);
  busy = true;
  controls();
  try {
    const parent = current.parents[0];
    const latest = await Drive.meta(current.id);
    if(latest.trashed || latest.parents?.[0]!==parent || latest.version!==version ||
       !latest.capabilities?.canModifyContent) {
      stale=true;
      throw Error("문서 위치, 권한 또는 버전이 변경되어 업로드를 중단했습니다.");
    }
    const name = crypto.randomUUID() + "." + file.type.split("/")[1];
    const entry = await Drive.create(parent, name, file.type, file);
    const path = current.path.slice(0, current.path.lastIndexOf("/") + 1) + name;
    info.linkTargets.push({ ...entry, path,linkOnly:true });
    indexFiles();
    const source = $("source");
    const url=wikiRelations.driveUrl(entry.id);
    if (Rich.active) Rich.insertImage(url);
    else source.setRangeText(
      "![이미지](" + url + ")",
      source.selectionStart,
      source.selectionEnd,
      "end",
    );
    if (!Rich.active) source.oninput();
    Editor.status("이미지를 Drive에 업로드했습니다. 편집을 취소해도 파일은 남습니다.");
  } catch (err) {
    Editor.status(err.message,true);
  } finally {
    busy = false;
    controls();
  }
};
