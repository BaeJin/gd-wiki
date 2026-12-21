const Drive = (() => {
  const config = window.wikiConfig;
  const enabled = Boolean(config.clientId || config.serverSession);
  const driveScope = "https://www.googleapis.com/auth/drive";
  const scopes = [driveScope,driveScope+".appdata"];
  const api = "https://www.googleapis.com/drive/v3/";
  const upload = "https://www.googleapis.com/upload/drive/v3/files";
  const folder = "application/vnd.google-apps.folder";
  let token = "",
    expires = 0,
    identity = null;
  let timer;
  const sessions = !!config.serverSession;
  let renewable = false, refreshing = null, generation = 0;
  const channel = sessions && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("gd-session-v1") : null;
  if (channel) channel.onmessage = ({ data }) => {
    if (data === "logout" || (identity && data !== identity.sub)) {
      expire();
      Knowledge.clearAccount(identity?.sub).catch(() => {}).finally(() => location.replace(location.pathname));
    }
  };
  async function session(action, code) {
    const response = await fetch("/api/session", {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      referrerPolicy: "origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-GD-Wiki": "session" },
      body: JSON.stringify({ action, code, expectedSub: identity?.sub }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok) {
      const text = {
        signedOut: config.domain ? config.domain + " 계정 전용" : "로그인하세요.",
        expired: "로그인이 만료되었습니다. 다시 로그인하세요.",
        account: "다른 계정으로 로그인했습니다. 창을 새로고침하세요.",
        domain: config.domain + " 계정으로 로그인하세요.",
        scope: "Google 로그인에서 Drive와 앱 데이터 권한을 모두 허용해 주세요.",
        code: "Google 인증을 완료하지 못했습니다. 다시 로그인하세요.",
      }[result.error] || "로그인 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.";
      throw Object.assign(Error(text), { status: response.status, reason: result.error });
    }
    return result;
  }
  function accept(result) {
    const user = result.user;
    if (!user?.sub || !user.email_verified || (config.domain && user.hd !== config.domain) ||
        (identity && user.sub !== identity.sub) || !result.access_token ||
        !(result.expires_in > 30)) throw Error("Google 인증을 다시 시도하세요.");
    token = result.access_token;
    expires = Date.now() + result.expires_in * 1000 - 15000;
    identity = user;
    renewable = result.persistent && result.sessionUntil * 1000 > Date.now() + 90000;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (renewable) renew().catch(() => {});
      else expire();
    }, expires - Date.now() - (renewable ? 60000 : 0));
    return user;
  }
  async function renew() {
    if (refreshing) return refreshing;
    if (!renewable) {
      expire();
      throw Error("Google 계정을 다시 연결하세요.");
    }
    const revision = generation;
    refreshing = session("restore").then(result => {
      if (generation !== revision) throw Error("세션이 종료되었습니다.");
      return accept(result);
    }).catch(err => {
      if (generation === revision) {
        if ((!err.status || err.status >= 500) && Date.now() + 10000 < expires) {
          clearTimeout(timer);
          timer = setTimeout(() => renew().catch(() => {}), 10000);
        } else {
          expire();
          $("gateStatus").textContent = err.message;
        }
      }
      throw err;
    }).finally(() => { refreshing = null; });
    return refreshing;
  }
  async function resume() {
    if (token && Date.now() >= expires) await renew();
  }
  // Tab-only sessions have no refresh cookie. Use Google's in-memory token
  // directly, never send a browser-supplied token to our revocation endpoint.
  function revokeAccess(access) {
    return new Promise(resolve => {
      const oauth = window.google?.accounts?.oauth2;
      if (!access || !oauth?.revoke) return resolve(false);
      const timeout = setTimeout(() => resolve(false), 8000);
      const finish = ok => { clearTimeout(timeout); resolve(ok); };
      try {
        oauth.revoke(access, result => finish(result?.successful === true));
      } catch {
        finish(false);
      }
    });
  }
  async function logout({ revoke = false } = {}) {
    const access = token;
    const account = identity?.sub;
    expire();
    let revoked = false;
    try {
      if (sessions) {
        if (refreshing) await refreshing.catch(() => {});
        const result = await session(revoke ? "revoke" : "logout");
        channel?.postMessage("logout");
        if (revoke) revoked = result.revoked === true || await revokeAccess(access);
      }
    } finally {
      await Knowledge.clearAccount(account);
    }
    identity = null;
    return { revoked };
  }
  async function serverLogin(automatic) {
    let code;
    if (!automatic) {
      code = await new Promise((resolve, reject) => {
        window.google.accounts.oauth2.initCodeClient({
          client_id: config.clientId,
          ux_mode: "popup",
          hd: config.domain || undefined,
          include_granted_scopes: false,
          scope: "openid email " + scopes.join(" "),
          select_account: !identity,
          ...(identity ? { login_hint: identity.email } : {}),
          callback: r => r.code ? resolve(r.code) : reject(Error("Google 승인이 취소되었습니다.")),
          error_callback: () => reject(Error("Google 로그인 창을 확인하세요.")),
        }).requestCode();
      });
    }
    const result = await session(automatic ? "restore" : "login", code);
    const user = accept(result);
    if (!automatic) channel?.postMessage(user.sub);
    $("temporarySession").hidden = result.persistent;
    return user;
  }
  function expire() {
    for(const id of ["compareDialog","createDialog"]) $(id)?.close?.();
    generation++;
    renewable = false;
    token = "";
    expires = 0;
    clearTimeout(timer);
    document.body.classList.add("locked");
    $("projectMenu")?.close();
    $("crossDrive")?.close();
    $("map").close();
    $("searchDialog").close();
    $("gateStatus").textContent =
      "인증이 만료되었습니다. 같은 계정으로 다시 로그인하세요.";
    $("signIn").disabled = false;
    $("signIn").textContent = "Google 다시 연결";
  }
  async function request(endpoint, options = {}, retry = 0, refreshed = false) {
    await resume();
    if (!token || Date.now() >= expires) {
      expire();
      throw Error("Google 계정을 다시 연결하세요.");
    }
    const writing = options.method && options.method !== "GET";
    if (writing && config.readOnly) throw Error("읽기 전용 모드입니다.");
    const url = endpoint.startsWith("https:") ? endpoint : api + endpoint;
    const sent = token;
    const response = await fetch(url, {
      ...options,
      ...(writing ? {redirect:"error"} : {}),
      cache: "no-store",
      headers: { ...options.headers, Authorization: "Bearer " + sent },
    });
    if (response.status === 401) {
      if (!refreshed && renewable) {
        if (sent === token) await renew();
        if (writing) throw Error("로그인을 갱신했습니다. 다시 시도하세요.");
        return request(endpoint, options, retry, true);
      }
      expire();
    }
    const limited = response.status === 429 || (response.status === 403 &&
      (await response.clone().json().catch(() => null))?.error?.errors?.some?.(
        e => ["rateLimitExceeded","userRateLimitExceeded","quotaExceeded"].includes(e.reason)));
    if (
      (limited || response.status >= 500) &&
      !options.method &&
      retry < 3
    ) {
      await new Promise((done) => setTimeout(done, 1000 * 2 ** retry + Math.random()*500));
      return request(endpoint, options, retry + 1, refreshed);
    }
    if (!response.ok) {
      if (limited) throw Object.assign(Error("Drive 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요."), {status:429});
      const err = Error(
        {
          401: "다시 로그인하세요.",
          403: "Drive 접근 권한을 확인하세요.",
          404: "파일을 찾을 수 없습니다.",
          412: "원본이 변경되었습니다. 최신 버전을 확인하세요.",
        }[response.status] || "Drive 오류 " + response.status,
      );
      err.status = response.status;
      throw err;
    }
    return response;
  }
  async function json(endpoint, options) {
    return (await request(endpoint, options)).json();
  }
  async function login(automatic = false) {
    if (sessions) return serverLogin(automatic);
    if (!config.clientId)
      throw Error(
        "public/config.js에 Google 웹 OAuth 클라이언트 ID를 등록하세요.",
      );
    if (!window.google?.accounts?.oauth2)
      throw Error(
        "Google 로그인 모듈을 불러오지 못했습니다. 네트워크를 확인하세요.",
      );
    const result = await new Promise((resolve, reject) => {
      google.accounts.oauth2
        .initTokenClient({
          client_id: config.clientId,
          include_granted_scopes: false,
          hd: config.domain || undefined,
          scope: enabled ? "openid email " + scopes.join(" ") : "openid email",
          ...(identity ? { login_hint: identity.email } : {}),
          callback: (r) =>
            r.error
              ? reject(Error("Google 승인이 취소되었습니다."))
              : resolve(r),
          error_callback: () => reject(Error("Google 로그인 창을 확인하세요.")),
        })
        .requestAccessToken({ prompt: identity ? "" : "select_account" });
    });
    if (
      enabled &&
      !scopes.every(s=>String(result.scope).split(" ").includes(s))
    )
      throw Error("Google 로그인에서 Drive와 앱 데이터 권한을 모두 허용해 주세요.");
    const response = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: "Bearer " + result.access_token } },
    );
    const user = await response.json();
    if (
      !response.ok ||
      !user.sub ||
      !user.email_verified ||
      (config.domain && user.hd !== config.domain)
    )
      throw Error(config.domain + " 계정으로 로그인하세요.");
    if (identity && identity.sub !== user.sub)
      throw Error("계정을 변경하려면 먼저 로그아웃하세요.");
    if (!result.access_token || !(Number(result.expires_in) > 30))
      throw Error("Google 인증을 다시 시도하세요.");
    token = result.access_token;
    expires = Date.now() + Number(result.expires_in) * 1000 - 30000;
    clearTimeout(timer);
    timer = setTimeout(expire, expires - Date.now());
    identity = user;
    return user;
  }
  function systemFiles(driveId, rows) {
    const dirs = rows.filter(e => e.name === ".index" && e.mimeType === folder && e.parents?.[0] === driveId);
    const children = dirs.length === 1 ? rows.filter(e => e.parents?.[0] === dirs[0].id) : [];
    const indexes = children.filter(e => e.name === "index.json");
    const configs = children.filter(e => e.name === "config.json");
    const unique = indexes.length===1 && !indexes[0].mimeType?.endsWith(".shortcut") &&
      indexes[0].mimeType!==folder;
    return {dir:dirs[0], index:unique ? indexes[0] : undefined, settings:configs[0],
      indexConflict:indexes.length>0 && !unique, ambiguous:dirs.length>1 || configs.length>1};
  }
  async function wiki(driveId, rows, previous) {
    const files = systemFiles(driveId, rows);
    if (!files.dir && !files.ambiguous)
      return assemble(driveId,rows,null,{...files,basic:true});
    if (files.ambiguous || !files.settings || files.settings.mimeType===folder || files.settings.mimeType?.endsWith(".shortcut"))
      throw Error("드라이브 최상단의 .index/config.json과 중복 파일을 확인하세요.");
    const same = previous?.settings?.id === files.settings.id && files.settings.version &&
      previous.settings.version === files.settings.version;
    const data = same ? previous.configData : await (await media(files.settings.id)).json();
    const view = data?.wiki ?? {};
    if (typeof view !== "object" || Array.isArray(view) ||
        (view.home != null && (typeof view.home !== "string" || !view.home.trim())))
      throw Error("config.json의 wiki.home을 확인하세요.");
    return assemble(driveId,rows,makeRelations.policy(data),{...files,basic:!files.index,homeSetting:view.home,configData:data});
  }
  async function relations(context, id) {
    if (context.ambiguous || !context.settings || !id || context.index?.id !== id)
      throw Error("index location");
    const result = await read(id);
    return { ...filterIndex(JSON.parse(result.body),context), version:id + ":" + result.version };
  }
  function filterIndex(data,context) {
    if (data?.format !== 2 || data.driveId !== context.driveId || !Array.isArray(data.documents))
      throw Error("invalid index");
    const visible = new Map(context.entries.filter(e => e.capabilities?.canDownload === true)
      .map(e => [e.id,e]));
    const targets = new Set(visible.keys());
    for (const row of context.linkTargets)
      if (row.capabilities?.canDownload === true) targets.add(row.id);
    const documents = [];
    for (const doc of data.documents) {
      const row = visible.get(doc.id);
      if (!row || !doc.sha || doc.sha !== row.sha256Checksum ||
          !Array.isArray(doc.refs) || !doc.refs.every(ref => typeof ref === "string") ||
          !Array.isArray(doc.bindings)) continue;
      const bindings = new Map(doc.bindings.filter(Array.isArray).map(([ref,target]) =>
        [ref,targets.has(target) ? target : "!unavailable"]));
      for (const ref of doc.refs) {
        const id=makeRelations.canonicalId(ref);
        if (id && targets.has(id)) bindings.set(ref,id);
      }
      documents.push({
        id:doc.id, version:row.version, properties:doc.properties,
        ...(Array.isArray(doc.position) && doc.position.length === 2 &&
          doc.position.every(n => Number.isFinite(n) && Math.abs(n) < 1e7)
          ? {position:doc.position} : {}),
        ...(Number.isSafeInteger(doc.cluster) && doc.cluster>=-1 ? {cluster:doc.cluster} : {}),
        invalid:doc.invalid, refs:doc.refs,
        bindings:[...bindings],
      });
    }
    return { driveId:context.driveId, format:1, updated:data.updated, documents };
  }
  // Private, per Google account. This preference never authorizes a file operation.
  const settingsName="gd-wiki-drives.json";
  async function preferences() {
    const query=new URLSearchParams({spaces:"appDataFolder",q:"trashed=false and name='"+settingsName+"'",
      fields:"files(id,version),incompleteSearch,nextPageToken",pageSize:2});
    const {files,incompleteSearch,nextPageToken}=await json("files?"+query);
    if (!Array.isArray(files)||incompleteSearch||nextPageToken||files.length>1)
      throw Error("드라이브 목록 설정을 하나로 확인할 수 없습니다. 잠시 후 다시 시도하세요.");
    if(!files.length)return {ids:[]};
    const {id,version}=files[0];
    if(!id||!version)throw Error("설정 버전을 확인할 수 없습니다.");
    const data=await (await media(id)).json();
    if(data?.format!==1 || !Array.isArray(data.driveIds) ||
        !data.driveIds.every(v=>typeof v==="string" && /^[\w-]+$/.test(v)))
      throw Error("저장된 드라이브 목록 형식을 확인해 주세요.");
    return {id,version,ids:[...new Set(data.driveIds)]};
  }
  async function setPreference(driveId, add) {
    if(!/^[\w-]+$/.test(driveId))throw Error("드라이브 ID를 확인해 주세요.");
    const before=await preferences();
    if(before.ids.includes(driveId)===add)return before.ids;
    const ids=add?[...before.ids,driveId]:before.ids.filter(i=>i!==driveId);
    const text=JSON.stringify({format:1,driveIds:ids});
    if(before.id){
      const tag=await json("https://www.googleapis.com/drive/v2/files/"+encodeURIComponent(before.id)+"?fields=etag,version");
      if(!tag.etag||tag.version!==before.version)throw Error("다른 기기에서 목록을 변경했습니다. 다시 시도하세요.");
      await json("https://www.googleapis.com/upload/drive/v2/files/"+encodeURIComponent(before.id)+"?uploadType=media&fields=id",{
        method:"PUT",headers:{"If-Match":tag.etag,"Content-Type":"application/json; charset=utf-8"},body:text
      });
    }else{
      const boundary=crypto.randomUUID();
      const body=["--"+boundary,"Content-Type: application/json; charset=UTF-8","",
        JSON.stringify({name:settingsName,parents:["appDataFolder"],mimeType:"application/json"}),
        "--"+boundary,"Content-Type: application/json; charset=UTF-8","",text,"--"+boundary+"--",""].join("\r\n");
      await json(upload+"?uploadType=multipart&fields=id",{method:"POST",
        headers:{"Content-Type":"multipart/related; boundary="+boundary},body});
    }
    return ids;
  }
  async function projects() {
    const args = new URLSearchParams({
      pageSize: 100,
      fields: "nextPageToken,drives(id,name,capabilities(canManageMembers))",
    });
    const drives = new Map();
    for (;;) {
      const page = await json("drives?" + args);
      for (const drive of page.drives || []) drives.set(drive.id, drive);
      if (!page.nextPageToken) break;
      args.set("pageToken", page.nextPageToken);
    }
    return [...drives.values()].sort((a,b) => a.name.localeCompare(b.name, "ko", {numeric:true}) ||
      a.id.localeCompare(b.id));
  }
  const inventoryFields = "id,name,parents,mimeType,version,createdTime,modifiedTime,lastModifyingUser(displayName),size,sha256Checksum,capabilities(canDownload)";
  async function list(driveId, q = "trashed = false", progress) {
    const args = new URLSearchParams({
      corpora: "drive",
      driveId,
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      q,
      pageSize: 1000,
      fields:
        "nextPageToken,incompleteSearch,files(" + inventoryFields + ")",
    });
    const rows = [];
    do {
      const data = await json("files?" + args);
      if (data.incompleteSearch)
        throw Error("Drive 검색을 완료하지 못했습니다. 다시 시도하세요.");
      rows.push(...(data.files || []));
      progress?.(rows.length);
      if (!data.nextPageToken) break;
      args.set("pageToken", data.nextPageToken);
    } while (true);
    return rows;
  }
  async function inventory(driveId) {
    return assemble(driveId, await list(driveId));
  }
  function assemble(driveId, rows, policy, system = systemFiles(driveId, rows)) {
    const byId = new Map(rows.map(row => [row.id, row]));
    const paths = new Map([[driveId, ""]]);
    function folderPath(id, seen = new Set()) {
      if (paths.has(id)) return paths.get(id);
      const row = byId.get(id);
      if (!row || row.mimeType !== folder || !row.name || row.name.toLowerCase() === ".index" || seen.has(id)) return;
      seen.add(id);
      const parent = folderPath(row.parents?.[0], seen);
      if (parent === undefined) return;
      const path = (parent ? parent + "/" : "") + row.name.replaceAll("/", "／");
      paths.set(id, path);
      return path;
    }
    const entries = [], linkTargets = [];
    for (const row of rows) {
      if (!row.name || row.mimeType === folder || row.mimeType.endsWith(".shortcut") ||
          row.name === "desktop.ini" || row.name.startsWith("~$")) continue;
      const parent = folderPath(row.parents?.[0]);
      if (parent === undefined) continue;
      const path = (parent ? parent + "/" : "") + row.name.replaceAll("/", "／");
      if (policy && !policy.allows(path)) continue;
      if (/\.md$/i.test(row.name)) entries.push({...row,path});
      else if (row.capabilities?.canDownload === true) linkTargets.push({...row,linkOnly:true,path});
    }
    const setting = system.homeSetting;
    let home;
    if (setting) {
      home = entries.find(e => e.id === setting);
      if (!home) {
        const path = setting.replace(/^\/+/, "").normalize("NFC");
        const matches = entries.filter(e => e.path.normalize("NFC") === path);
        if (matches.length === 1) home = matches[0];
      }
    }
    // Only visible navigation branches need folder actions. A duplicate path
    // cannot identify one folder, even when only one of them contains files.
    const folders=new Map();
    for(const row of rows) {
      if(row.mimeType!==folder || row.trashed)continue;
      const path=folderPath(row.id);
      if(path)folders.set(path,folders.has(path)?null:{...row,path});
    }
    return {driveId,rows,entries,linkTargets,home,...system,folders};
  }
  async function search(driveId, query) {
    const escaped = query.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
    return new Set(
      (
        await list(
          driveId,
          "trashed = false and fullText contains '" + escaped + "'",
        )
      ).map((e) => e.id),
    );
  }
  const file = (id) =>
    "files/" + encodeURIComponent(id) + "?supportsAllDrives=true";
  const media = (id) => request(file(id) + "&alt=media");
  const meta = (id) =>
    json(file(id) + "&fields=id,name,version,mimeType,parents,driveId,trashed,capabilities(canDownload,canEdit,canModifyContent,canAddChildren,canRename,canTrash)");
  // Resolve foreign images without listing every file in a large archive.
  // These promises are shared only within one document render.
  function imageReader(origin, local) {
    const pending=new Map(), account=identity?.sub;
    function once(key,fn) {
      if (!pending.has(key)) pending.set(key,fn());
      return pending.get(key);
    }
    async function allowed(f) {
      const drive=f.driveId;
      if(!drive || drive===origin || !/^[\w-]+$/.test(drive))return false;
      const policy=await once("policy:"+drive,async()=>{
        const dirs=await list(drive,"trashed = false and '"+drive+"' in parents and name = '.index'");
        const {dir,ambiguous}=systemFiles(drive,dirs);
        if(ambiguous) throw Error("중복된 설정 폴더");
        if(!dir)return null;
        const configs=await list(drive,"trashed = false and '"+dir.id+"' in parents and name = 'config.json'");
        const view=await wiki(drive,[...dirs,...configs]);
        return makeRelations.policy(view.configData);
      });
      const parts=[f.name.replaceAll("/","／")],seen=new Set();
      let parent=f.parents?.[0];
      while(parent!==drive) {
        if(!parent || seen.has(parent))return false;
        seen.add(parent);
        const row=await once("folder:"+parent,()=>meta(parent));
        if(row.id!==parent || row.driveId!==drive || row.trashed || row.mimeType!==folder ||
           !row.name || row.name.toLowerCase()===".index")return false;
        parts.unshift(row.name.replaceAll("/","／"));
        parent=row.parents?.[0];
      }
      return !policy || policy.allows(parts.join("/"));
    }
    return id=>once("image:"+id,async()=>{
      const known=local().get(id);
      if(!known) {
        const f=await meta(id);
        if(f.id!==id || f.trashed || !f.capabilities?.canDownload ||
           !/^image\/(png|jpeg|gif|webp)$/i.test(f.mimeType) || !await allowed(f))
          throw Error("이미지 접근 불가");
      } else if(!known.linkOnly || known.trashed || known.capabilities?.canDownload===false)
        throw Error("이미지 접근 불가");
      if(!account || identity?.sub!==account)throw Error("세션 변경");
      const blob=await (await media(id)).blob();
      if(identity?.sub!==account || !/^image\/(png|jpeg|gif|webp)$/i.test(blob.type))
        throw Error("이미지 형식 또는 세션 확인 필요");
      return blob;
    });
  }
  function editable(f) {
    return !config.readOnly && !f.trashed && /\.md$/i.test(f.name) &&
      !f.mimeType?.startsWith("application/vnd.google-apps.") &&
      f.capabilities?.canEdit === true && f.capabilities.canModifyContent === true;
  }
  async function canCreate(parent) {
    const dir=await meta(parent);
    return !config.readOnly && !dir.trashed && dir.mimeType===folder && dir.capabilities?.canAddChildren===true;
  }
  async function readableMeta(id) {
    const file = await meta(id);
    if (file.trashed) throw Object.assign(Error("휴지통에 있는 문서입니다."), {status:404});
    if (file.capabilities?.canDownload !== true)
      throw Object.assign(Error("Drive에서 이 문서의 본문 접근이 제한되었습니다."), {status:403});
    if (!file.version) throw Error("문서 버전을 확인할 수 없습니다.");
    return file;
  }
  async function read(id, known) {
    const before = await readableMeta(id);
    if (before.version === known)
      return {
        unchanged: true,
        editable: editable(before),
      };
    const body = await (await media(id)).text();
    const after = await readableMeta(id);
    if (after.version !== before.version)
      throw Error("원본이 변경되었습니다. 다시 열어 주세요.");
    return {
      body,
      version: after.version,
      editable: editable(after),
    };
  }
  async function update(id, version, body) {
    const latest = await meta(id);
    if (!editable(latest)) throw Error("현재 Drive에서 이 Markdown을 수정할 수 없습니다. 작성한 내용은 편집기에 남아 있습니다.");
    const snapshot = await json(
      "https://www.googleapis.com/drive/v2/files/" + encodeURIComponent(id) +
      "?supportsAllDrives=true&fields=etag,version");
    if (!version || !snapshot.etag || latest.version !== version || snapshot.version !== version)
      throw Object.assign(Error("원본이 변경되었습니다. 최신 버전을 확인하세요."),{status:412});
    // Use the same API version for the ETag and conditional media update.
    // Never retry without If-Match or automatically rebase the edited text.
    return json("https://www.googleapis.com/upload/drive/v2/files/"+encodeURIComponent(id)+
      "?uploadType=media&supportsAllDrives=true&newRevision=true&fields=id,version",{
        method:"PUT",signal:AbortSignal.timeout(45000),headers:{"Content-Type":"text/markdown; charset=utf-8","If-Match":snapshot.etag},body
      });
  }
  // Only a unique, exact sibling is a write target. The navigation's
  // punctuation fallback is deliberately not used here.
  async function renamePlan(driveId, doc, version, name) {
    const parent = doc.parents?.[0];
    if (config.readOnly || !parent || !/^[\w-]+$/.test(parent) || !version || !/\.md$/i.test(doc.name))
      throw Error("Drive 문서 위치를 확인하세요.");
    const siblings = await list(driveId, "'" + parent + "' in parents and trashed = false");
    const original = doc.name.slice(0,-3);
    const files = siblings.filter(e => e.mimeType !== folder && /\.md$/i.test(e.name) && e.name.slice(0,-3) === original);
    const dirs = siblings.filter(e => e.mimeType === folder && e.name === original);
    if (files.length !== 1 || files[0].id !== doc.id || files[0].name !== doc.name ||
        files[0].version !== version || dirs.length > 1)
      throw Error("문서가 변경되었거나 같은 이름이 여러 개입니다. Drive에서 확인하세요.");
    const dir = dirs[0];
    const filename = name + doc.name.slice(-3);
    if (name && siblings.some(e => e.id !== doc.id && e.id !== dir?.id &&
        (tidy(e.name) === tidy(filename) || tidy(e.name) === tidy(name))))
      throw Error("같은 이름의 파일이나 폴더가 있습니다.");
    return {doc:files[0], dir, filename};
  }
  const v2File = id => "https://www.googleapis.com/drive/v2/files/" + encodeURIComponent(id) +
    "?supportsAllDrives=true&fields=id,title,etag,version";
  async function trashDocument(doc,version) {
    if(config.readOnly || !version || !/\.md$/i.test(doc.name))throw Error("삭제할 문서를 확인하세요.");
    const [live,tag]=await Promise.all([meta(doc.id),json(v2File(doc.id))]);
    if(live.capabilities?.canTrash!==true)throw Error("Drive에서 이 문서를 휴지통으로 옮길 권한이 없습니다.");
    if(live.id!==doc.id || live.mimeType===folder || live.trashed || live.name!==doc.name ||
       live.parents?.[0]!==doc.parents?.[0] || live.version!==version || tag.version!==version || !tag.etag)
      throw Error("파일명, 위치 또는 버전이 변경되었습니다. 동기화 후 다시 시도하세요.");
    const result=await json(file(doc.id)+"&fields=id,trashed,version",{
      method:"PATCH",signal:AbortSignal.timeout(45000),
      headers:{"Content-Type":"application/json","If-Match":tag.etag},
      body:JSON.stringify({trashed:true})
    });
    if(result.id!==doc.id || !result.trashed)throw Error("이동 결과를 확인할 수 없습니다. Drive에서 확인하세요.");
    return {id:doc.id,name:doc.name,parents:doc.parents,version:result.version};
  }
  async function restoreDocument(driveId,doc){
    if(config.readOnly || !doc.version || !/^[\w-]+$/.test(doc.parents?.[0]||""))
      throw Error("삭제 당시의 문서 정보를 확인할 수 없습니다.");
    const [live,tag]=await Promise.all([
      json(file(doc.id)+"&fields=id,name,parents,driveId,version,trashed,explicitlyTrashed,capabilities(canUntrash)"),
      json(v2File(doc.id))
    ]);
    if(live.id!==doc.id || live.driveId!==driveId || !live.trashed || !live.explicitlyTrashed ||
       live.version!==doc.version || tag.version!==doc.version || !tag.etag ||
       live.name!==doc.name || live.parents?.[0]!==doc.parents[0])
      throw Error("삭제 후 문서 상태가 변경되어 복원을 중단했습니다.");
    if(!live.capabilities?.canUntrash)throw Error("Drive에서 이 문서를 복원할 권한이 없습니다.");
    const siblings=await list(driveId,"'"+doc.parents[0]+"' in parents and trashed = false");
    if(siblings.some(row=>tidy(row.name)===tidy(doc.name)))
      throw Error("원래 위치에 같은 이름의 파일이 있어 복원을 중단했습니다.");
    const row=await json(file(doc.id)+"&fields="+inventoryFields+",trashed",{
      method:"PATCH",signal:AbortSignal.timeout(45000),
      headers:{"Content-Type":"application/json","If-Match":tag.etag},
      body:JSON.stringify({trashed:false})
    });
    if(row.id!==doc.id || row.trashed!==false || !row.version || row.name!==doc.name ||
       row.parents?.[0]!==doc.parents[0])throw Error("복원 결과를 Drive에서 확인하세요.");
    return row;
  }
  async function renameSnapshot(row) {
    const [live, tag] = await Promise.all([meta(row.id), json(v2File(row.id))]);
    if (!live.capabilities?.canRename) throw Error("Drive에서 이름 변경 권한을 확인하세요. " + row.name);
    if (live.trashed || live.name !== row.name || live.parents?.[0] !== row.parents[0] ||
        !row.version || live.version !== row.version || tag.version !== row.version || !tag.etag)
      throw Error("이름, 위치 또는 버전이 변경되었습니다. 동기화 후 다시 시도하세요.");
    return tag;
  }
  async function patchName(row, tag, title) {
    const result = await json(v2File(row.id), {
      method:"PATCH", signal:AbortSignal.timeout(45000),
      headers:{"Content-Type":"application/json","If-Match":tag.etag},
      body:JSON.stringify({title})
    });
    if (result.id !== row.id || result.title !== title || !result.version)
      throw Error("Drive 이름 변경 결과를 확인할 수 없습니다.");
    return result;
  }
  async function rename(driveId, plan, name) {
    if (!name || name !== name.trim() || name.startsWith(".") || name.endsWith(".") ||
        /[\\/:*?"<>|#\[\]]/.test(name)) throw Error("파일명을 확인하세요.");
    const {doc,dir,filename} = await renamePlan(driveId,plan.doc,plan.doc.version,name);
    if (dir?.id !== plan.dir?.id || dir?.version !== plan.dir?.version)
      throw Error("연결된 폴더가 변경되었습니다. 동기화 후 다시 시도하세요.");
    const [docTag,dirTag] = await Promise.all([renameSnapshot(doc),dir && renameSnapshot(dir)]);
    let renamedDir;
    try {
      if (dir) renamedDir = await patchName(dir,dirTag,name);
      const result = await patchName(doc,docTag,filename);
      return [result,...(dir ? [renamedDir] : [])];
    } catch (error) {
      // A lost response doesn't mean the write failed. Never undo a concurrent rename.
      const [live,folderNow] = await Promise.all([meta(doc.id),dir && meta(dir.id)]).catch(()=>[]);
      if (live && !live.trashed && live.name === doc.name && live.parents?.[0] === doc.parents[0]) {
        if (!dir || folderNow?.name === dir.name) throw error;
        if (renamedDir?.etag && folderNow?.version === renamedDir.version && folderNow.name === name) {
          const restored = await patchName(dir,renamedDir,dir.name).catch(()=>null);
          if (restored) throw Error("파일명 변경에 실패해 폴더명을 복원했습니다. " + error.message);
        }
      }
      throw Error("이름 변경이 일부 적용됐을 수 있습니다. 편집 내용을 보관하고 Drive에서 파일과 폴더 이름을 확인하세요.");
    }
  }
  // Always resolve the parent by its Drive ID. Navigation's approximate pairs
  // are for display only and must never select a write destination.
  function childLocation(rows,doc) {
    const parent=doc.parents?.[0], name=doc.name?.slice(0,-3);
    if(!parent || !name || name.startsWith(".") || /[\\/]/.test(name))
      throw Error("Drive에서 상위 문서 이름과 위치를 확인하세요.");
    const siblings=rows.filter(x=>x.parents?.[0]===parent && !x.trashed);
    const key=s=>s.normalize("NFC").toLowerCase();
    const loose=s=>key(s).replace(/[\[\]]/g,"").replace(/(\S)-(?=\s)/g,"$1").replace(/\s+/g," ").trim();
    const originals=siblings.filter(x=>x.mimeType!==folder && key(x.name)===key(doc.name));
    const dirs=siblings.filter(x=>x.mimeType===folder && key(x.name)===key(name));
    if(originals.length!==1 || originals[0].id!==doc.id || originals[0].name!==doc.name ||
       dirs.length>1 || (dirs.length && dirs[0].name!==name) ||
       (!dirs.length && siblings.some(x=>x.mimeType===folder && loose(x.name)===loose(name))))
      throw Error("동일하거나 비슷한 이름의 문서·폴더가 있거나 문서 위치가 바뀌었습니다. Drive에서 확인하세요.");
    return {parent,name,dir:dirs[0]};
  }
  function postFolder(parent,name){
    return json("files?supportsAllDrives=true&fields=id,name,parents,mimeType,version",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({name,parents:[parent],mimeType:folder})
    });
  }
  async function createFolder(driveId,dir,name){
    if(config.readOnly || !/^[\w-]+$/.test(dir.id) || !name || /[\/]/.test(name) || name.startsWith("."))
      throw Error("폴더 위치와 이름을 확인하세요.");
    const siblings=await list(driveId,"'"+dir.id+"' in parents and trashed = false");
    if(siblings.some(e=>tidy(e.name)===tidy(name) || tidy(e.name)===tidy(name+".md")))
      throw Error("같은 이름의 파일이나 폴더가 있습니다.");
    const live=await meta(dir.id);
    if(live.trashed || live.mimeType!==folder || live.name!==dir.name || live.parents?.[0]!==dir.parents[0])
      throw Error("폴더가 변경되었습니다. 동기화 후 다시 시도하세요.");
    if(!live.capabilities?.canAddChildren)throw Error("Drive에서 하위 폴더를 만들 권한이 없습니다.");
    return postFolder(dir.id,name);
  }
  async function childFolder(driveId,doc,expected) {
    if(config.readOnly)throw Error("읽기 전용입니다.");
    const parent=doc.parents[0];
    const inspect=async()=>childLocation(await list(driveId,"'"+parent+"' in parents and trashed = false"),doc);
    const {dir,name}=await inspect();
    if(dir?.id!==expected?.id)throw Error("하위 폴더가 변경되었습니다. 동기화 후 다시 시도하세요.");
    if(dir)return dir;
    if(!await canCreate(parent))throw Error("Drive에서 하위 폴더를 만들 권한이 없습니다.");
    const row=await postFolder(parent,name);
    if(!row.id || (await inspect()).dir?.id!==row.id)
      throw Error("생성한 하위 폴더를 확인할 수 없습니다. 동기화 후 확인하세요.");
    return row;
  }
  async function create(parent, name, type, content) {
    if (!parent || !name || /[\\/]/.test(name) || name.startsWith(".") ||
        !(type==="text/markdown" && /\.md$/i.test(name) && typeof content==="string" ||
          /^image\/(png|jpeg|gif|webp)$/.test(type) && content instanceof Blob))
      throw Error("문서 또는 이미지 형식을 확인하세요.");
    if (!await canCreate(parent)) throw Error("이 폴더에 파일을 추가할 권한이 없습니다.");
    const escaped = s => s.replace(/\\/g,"\\\\").replace(/'/g,"\\'");
    const query = new URLSearchParams({q:"'"+escaped(parent)+"' in parents and trashed=false and name='"+escaped(name)+"'",
      supportsAllDrives:true,includeItemsFromAllDrives:true,fields:"files(id),incompleteSearch",pageSize:1});
    const existing=await json("files?"+query);
    if(existing.incompleteSearch || existing.files?.length) throw Error("같은 이름의 파일이 있는지 확인하고 다른 이름을 사용하세요.");
    const metadata = { parents: [parent], name, mimeType: type };
    const boundary = crypto.randomUUID();
    const body = new Blob([
      [
        "--" + boundary,
        "Content-Type: application/json; charset=utf-8",
        "",
        JSON.stringify(metadata),
        "--" + boundary,
        "Content-Type: " + type,
        "",
        "",
      ].join("\r\n"),
      content,
      "\r\n--" + boundary + "--\r\n",
    ]);
    return json(
      upload + "?uploadType=multipart&supportsAllDrives=true&fields=id,version",
      {
        method: "POST",
        headers: { "Content-Type": "multipart/related; boundary=" + boundary },
        body,
      },
    );
  }
  async function cursor(driveId) {
    return (
      await json(
        "changes/startPageToken?driveId=" +
          encodeURIComponent(driveId) +
          "&supportsAllDrives=true",
      )
    ).startPageToken;
  }
  async function changes(driveId, pageToken, rows, progress) {
    const args = new URLSearchParams({
      driveId,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      includeRemoved: true,
      pageSize: 1000,
      fields:
        "changes(changeType,fileId,removed,file(" + inventoryFields + ",trashed,driveId)),newStartPageToken,nextPageToken",
    });
    let byId,
      count = 0;
    while (true) {
      const page = await json("changes?" + args);
      for (const change of page.changes || []) {
        if (change.changeType === "drive" || !change.fileId)
          return { rescan: true };
        byId ??= new Map(rows.map((row) => [row.id, row]));
        const file = change.file;
        if (
          change.removed ||
          file?.trashed ||
          (file?.driveId && file.driveId !== driveId)
        )
          byId.delete(change.fileId);
        else if (file?.name && file.mimeType) byId.set(file.id, file);
        else return { rescan: true };
        count++;
      }
      if (count)
        progress?.("변경 사항 " + count.toLocaleString() + "건 반영 중…");
      if (!page.nextPageToken) {
        if (!page.newStartPageToken) return { rescan: true };
        return {
          cursor: page.newStartPageToken,
          rows: byId ? [...byId.values()] : rows,
          dirty: !!byId,
        };
      }
      args.set("pageToken", page.nextPageToken);
    }
  }

  async function refresh(driveId, saved, progress) {
    if (saved?.cursor && Array.isArray(saved.rows)) {
      try {
        const delta = await changes(driveId, saved.cursor, saved.rows, progress);
        if (!delta.rescan) return delta;
      } catch (err) {
        if (![400, 410].includes(err.status)) throw err;
      }
    }
    // Capture a baseline before listing so concurrent changes are replayed.
    progress?.("Drive 목록 준비 중…");
    const start = await cursor(driveId);
    const rows = await list(driveId, "trashed = false", (count) =>
      progress?.("목록 수신 · " + count.toLocaleString() + "개"),
    );
    return { rows, cursor: start, dirty: true };
  }

  return {
    trashDocument, restoreDocument, renamePlan, rename, childLocation, childFolder,
    canCreate, createFolder,
    create,
    login,
    logout,
    resume,
    projects, preferences, setPreference,
    wiki,
    relations,
    meta,
    inventory,
    read,
    media, imageReader,
    update,
    refresh,
    assemble,
    search,
    enabled,
    get active() {
      return !!token && Date.now() < expires;
    },
    expire,
    get user() {
      return identity;
    },
  };
})();
