const Knowledge = (() => {
  const records = new Map(),
    incoming = new Map(),
    outgoing = new Map(),
    docs = new Map();
  let generation = 0,
    scope = "",
    building = false;
  const title = (e) => e.path.split("/").pop().replace(/\.md$/i, "");
  const extract = wikiRelations.extract;
  // A binding outlives the body version and the target's presence in the list.
  // Use one row per source so other tabs indexing unrelated pages do not overwrite it.
  const bindings = new Map();
  let prefix = "";
  let centralVersion = "", centralUpdated = "";
  function centralFile() {
    return mode === "cloud" && info?.index?.id;
  }
  async function refreshCentral(manual) {
    const id = centralFile();
    const epoch = generation, context = info;
    try {
      if (!id) throw Error("missing index");
      if (!manual && centralVersion) {
        const file = await Drive.meta(id);
        if (file.trashed) throw Error("missing");
        if (centralVersion === id + ":" + file.version) return "";
      }
      const data = await Drive.relations(context,id);
      if (epoch !== generation || info !== context || !Drive.active) return null;
      if (data?.driveId !== project ||
          data.format !== 1 || !data.version || !Array.isArray(data.documents))
        throw Error("invalid");
      const before = current && JSON.stringify([...(bindings.get(current.id) || [])]);
      importBindings(data);
      restore(data);
      centralVersion = data.version;
      centralUpdated = data.updated;
      derive();
      if (current && !editing && before !== JSON.stringify([...(bindings.get(current.id) || [])])) {
        const scroll = window.scrollY;
        render(base);
        window.scrollTo(0,scroll);
      }
      if (activeFilters) files();
      await cache(snapshot(true));
      return "";
    } catch (err) {
      if (epoch !== generation || info !== context) return null;
      centralVersion = "";
      return "문서 연결 정보 갱신 지연 · " + (err.status || err.name);
    }
  }
  function boundId(source, ref) {
    return mode === "cloud" && source
      ? bindings.get(source.id)?.get(ref)
      : undefined;
  }
  function importBindings(data) {
    if (!prefix || data?.driveId !== project || !Array.isArray(data.documents)) return;
    const changes = [];
    for (const item of data.documents) {
      if (!byId.has(item.id) || !Array.isArray(item.bindings) ||
          !Array.isArray(item.refs) || item.version !== byId.get(item.id).version) continue;
      const links = new Map(bindings.get(item.id));
      for (const pair of item.bindings) {
        if (!Array.isArray(pair)) continue;
        const [ref, id] = pair;
        if (typeof ref === "string" && typeof id === "string" && id &&
            item.refs.includes(ref)) {
          if (id === "!unavailable" && links.has(ref) && !byId.has(links.get(ref))) continue;
          links.set(ref, id);
        }
      }
      const previous = bindings.get(item.id);
      if ([...links].some(([ref,id]) => previous?.get(ref) !== id)) {
        bindings.set(item.id, links);
        changes.push([item.id, links]);
      }
    }
    void persistBindings(changes);
  }
  async function prepareBindings(shared) {
    bindings.clear();
    prefix = mode === "cloud" ? "links:v1:" + Drive.user.sub + ":" + project + ":" : "";
    if (!prefix) return;
    try {
      const db = await openDatabase();
      const range = IDBKeyRange.bound(prefix, prefix + "\uffff");
      const rows = await new Promise((resolve, reject) => {
        const req = db.transaction("projects").objectStore("projects").getAll(range);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const removed = [];
      const available = new Set(info.rows.map((e) => e.id));
      for (const { id, links } of rows) {
        if (byId.has(id)) bindings.set(id, links);
        else if (!available.has(id)) removed.push(prefix + id);
      }
      await forget(removed);
    } catch {
      message("저장된 링크를 읽지 못했습니다. 현재 경로를 사용합니다.");
    }
    importBindings(shared);
  }
  async function persistBindings(changes) {
    if (!changes.length) return;
    const key = prefix;
    try {
      const db = await openDatabase();
      if (!Drive.active || !key) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        const store = tx.objectStore("projects");
        for (const [id, links] of changes) {
          if (links.size) store.put({ id, links }, key + id);
          else store.delete(key + id);
        }
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      message("이 브라우저에 문서 연결을 저장하지 못했습니다.");
    }
  }
  // Use the draft's outgoing links instead of the saved ones for this page.
  // All other edges come from the graph already available to this user.
  function linkSuggestions(doc, body, query, limit=7) {
    const q=tidy(query.trim());
    const children=mode==="cloud" && info ? directChildren(doc) : [];
    const readable=e=>e && e.id!==doc.id && (mode==="cloud"
      ? e.capabilities?.canDownload===true : !/[\]\n|]/.test(e.path));
    const matches=e=>readable(e) && (!q || tidy(q.includes("/")?e.path:title(e)).includes(q));
    const linked=new Set();
    for(const ref of extract(body).refs){
      const target=resolveFile(ref,doc);
      if(target && docs.has(target.id))linked.add(target.id);
    }
    const results=[];
    const seen=new Set([doc.id]);
    for(const e of children){
      if(!linked.has(e.id) && matches(e)){
        results.push(e);
        if(results.length===limit)return results;
      }
    }
    const pinned=new Set(results.map(e=>e.id));
    let layer=[doc.id];
    while(layer.length){
      const next=[], hits=[];
      for(const id of layer){
        for(const edges of [id===doc.id?linked:outgoing.get(id),incoming.get(id)]){
          if(!edges)continue;
          for(const other of edges){
            if(seen.has(other))continue;
            seen.add(other);
            const e=docs.get(other);
            if(!readable(e))continue;
            next.push(other);
            if(!pinned.has(other) && matches(e))hits.push(e);
          }
        }
      }
      hits.sort((a,b)=>collator.compare(title(a),title(b)) || collator.compare(a.path,b.path));
      results.push(...hits.slice(0,limit-results.length));
      if(results.length===limit)return results;
      layer=next;
    }
    // No shared index is required. Prefer siblings among disconnected pages.
    const rest=[];
    for(const e of entries){
      if(!isMD(e) || seen.has(e.id) || pinned.has(e.id) || !matches(e))continue;
      if(doc.parents?.[0] && e.parents?.[0]===doc.parents[0]){
        results.push(e);
        if(results.length===limit)return results;
      }else if(rest.length<limit)rest.push(e);
    }
    return results.concat(rest.slice(0,limit-results.length));
  }
  function derive() {
    const changes = [];
    incoming.clear();
    outgoing.clear();
    for (const [id, record] of records) {
      const to = new Set();
      const previous = bindings.get(id);
      const links = new Map();
      for (const ref of record.refs) {
        const dest = resolveFile(ref, docs.get(id));
        const targetId = wikiRelations.driveId(ref) ? dest?.id : previous?.get(ref) || dest?.id;
        if (prefix && targetId) links.set(ref, targetId);
        if (!dest || !docs.has(dest.id) || dest.id === id) continue;
        to.add(dest.id);
        if (!incoming.has(dest.id)) incoming.set(dest.id, new Set());
        incoming.get(dest.id).add(id);
      }
      if (prefix && (links.size !== (previous?.size || 0) ||
          [...links].some(([ref, target]) => previous?.get(ref) !== target))) {
        bindings.set(id, links);
        changes.push([id, links]);
      }
      outgoing.set(id, to);
    }
    void persistBindings(changes);
    graphView.refresh();
    showLinks();
  }
  function updateLinkVisibility() {
    $("related").hidden = !current || editing || !$("backlinks").childElementCount;
  }
  function showLinks() {
    const panel = $("backlinks");
    panel.replaceChildren();
    // Keep the entire link graph for search and graph view. Deduplicate only here.
    const ancestors = new Set(current ? documentTrail(current).map(part => part.page?.id) : []);
    for (const id of incoming.get(current?.id) || []) {
      const doc = docs.get(id);
      if (ancestors.has(id) || !doc || doc.capabilities?.canDownload === false) continue;
      const button = document.createElement("button");
      button.textContent = title(doc);
      button.title = doc.path;
      button.onclick = () => openDoc(doc);
      panel.append(button);
    }
    $("backCount").textContent = "이 문서를 참조하는 문서 " + panel.childElementCount;
    updateLinkVisibility();
  }
  // Private rendering data lives only in the signed-in account's browser.
  // Keep bodies out of the portable relationship index and Drive publications.
  let database;
  function openDatabase() {
    if (!database)
      database = new Promise((resolve, reject) => {
        const req = indexedDB.open("gd-relations", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("projects");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            database = null;
          };
          resolve(db);
        };
      });
    return database;
  }
  async function cache(write, key = scope) {
    if (!key) return;
    const db = await openDatabase();
    if (write && !Drive.active) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("projects", write ? "readwrite" : "readonly");
      const store = tx.objectStore("projects");
      const op = write ? store.put(write, key) : store.get(key);
      tx.oncomplete = () => resolve(op.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  function bodyKey(e) {
    return "body:v1:" + Drive.user.sub + ":" + project + ":" + e.id;
  }
  async function openBody(e, force = false) {
    if (mode !== "cloud") return read(e);
    const key = bodyKey(e);
    const saved = force ? null : await cache(null, key).catch(() => null);
    const known = typeof saved?.body === "string" ? saved.version : undefined;
    try {
      // Only the live Drive response can authorize reuse, never the cached file list.
      const data = await Drive.read(e.id, known);
      if (!Drive.active || key !== bodyKey(e)) throw Error("Drive 연결이 변경되었습니다.");
      return data.unchanged
        ? { body:saved.body, version:known, editable:data.editable, cached:true }
        : data;
    } catch (err) {
      if ([403,404].includes(err.status)) await forget([key]).catch(() => {});
      throw err;
    }
  }
  async function clearAccount(sub) {
    if (!sub || !window.indexedDB) return;
    const db = await openDatabase();
    await new Promise((resolve,reject) => {
      const tx = db.transaction("projects","readwrite");
      const store = tx.objectStore("projects");
      for (const type of ["body:v1","files:v3","files:v4","relations:v2","links:v1"]) {
        const start = type + ":" + sub + ":";
        store.delete(IDBKeyRange.bound(start,start+"\uffff"));
      }
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  }
  function storeBody(e, body, version) {
    if (mode !== "cloud" || !Drive.active || !version) return;
    return cache({ body, version }, bodyKey(e)).catch(() => {});
  }
  async function forget(keys) {
    if (!keys.length) return;
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("projects", "readwrite");
      const store = tx.objectStore("projects");
      for (const key of keys) store.delete(key);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  }
  async function dropRevoked(nextEntries) {
    const allowed = new Set(nextEntries.map((e) => e.id));
    const keys = [...docs.values()]
      .filter((e) => !allowed.has(e.id))
      .map(bodyKey);
    const available = new Set(info.rows.map((e) => e.id));
    for (const id of bindings.keys()) {
      if (allowed.has(id)) continue;
      bindings.delete(id);
      if (!available.has(id)) keys.push(prefix + id);
    }
    if (!keys.length) return;
    await forget(keys).catch(() => {});
    const retained = snapshot(true);
    retained.documents = retained.documents.filter((item) => allowed.has(item.id));
    await cache(retained).catch(() => forget([scope]).catch(() => {}));
  }
  function snapshot(personal = false) {
    return {
      format: 1,
      driveId: project,
      updated: new Date().toISOString(),
      ...(personal ? { centralVersion, centralUpdated } : {}),
      complete: records.size === docs.size,
      documents: [...records].map(([id, r]) => ({
        id,
        path: docs.get(id).path,
        position: r.position, cluster: r.cluster,
        properties: r.properties,
        refs: r.refs,
        bindings: [...(bindings.get(id) || [])],
        invalid: r.invalid,
        version: r.version,
        ...(personal ? { bodyCached: r.bodyCached === true } : {}),
        links: [...(outgoing.get(id) || [])],
        attachments: [
          ...new Set(
            r.refs
              .map((ref) => resolveFile(ref, docs.get(id)))
              .filter((e) => e && !docs.has(e.id))
              .map((e) => e.id),
          ),
        ],
      })),
    };
  }
  function restore(data, personal = false) {
    if (
      data?.format !== 1 ||
      data.driveId !== project ||
      !Array.isArray(data.documents)
    )
      return;
    for (const item of data.documents) {
      const e = docs.get(item.id);
      if (
        !e ||
        !e.version ||
        item.version !== e.version ||
        !Array.isArray(item.refs) ||
        !item.refs.every((r) => typeof r === "string")
      )
        continue;
      records.set(e.id, {
        version: item.version,
        position: item.position, cluster: item.cluster,
        properties: item.properties || {},
        refs: item.refs,
        invalid: item.invalid,
        bodyCached: personal && item.bodyCached === true,
      });
    }
  }
  async function init() {
    const epoch = ++generation;
    centralVersion = centralUpdated = "";
    let previousComplete = false;
    $("exportIndex").hidden = mode !== "local";
    records.clear();
    docs.clear();
    for (const e of entries)
      if (isMD(e)) docs.set(e.id, e);
    scope = mode === "cloud" ? relationKey() : "";
    derive();
    if (mode === "demo") {
      for (const e of docs.values()) records.set(e.id, extract(e.body));
      derive();
      return;
    }
    if (!scope) return;
    try {
      const saved = await cache();
      previousComplete ||= saved?.complete === true && saved.driveId === project;
      if (epoch === generation) {
        restore(saved, true);
        if (centralFile() && saved?.driveId === project && saved.centralVersion) {
          centralVersion = saved.centralVersion;
          centralUpdated = saved.centralUpdated || "";
        }
      }
    } catch {
      message("이 브라우저에서는 캐시를 사용할 수 없습니다.");
    }
    if (epoch === generation) {
      derive();
      return previousComplete && records.size < docs.size;
    }
  }
  function refreshPaths() {
    for (const e of entries) if (docs.has(e.id)) docs.set(e.id,e);
    remember(current,base,version);
  }
  function remember(e, body, version, cached = false) {
    if (!docs.has(e.id)) return;
    if (!cached) storeBody(e, body, version);
    if (mode === "cloud" && records.get(e.id)?.version === version) {
      showLinks();
      return;
    }
    e.version = version;
    records.set(e.id, { ...extract(body), version, bodyCached: true });
    derive();
    if (scope && !building)
      cache(snapshot(true)).catch(() =>
        message("문서 정보를 이 브라우저에 저장하지 못했습니다."),
      );
  }
  async function build(manual = false) {
    if (mode === "cloud" || building || busy) return;
    const epoch = generation;
    building = true;
    controls();
    const queue = [...docs.values()].filter(
      (e) =>
        mode !== "cloud" ||
        records.get(e.id)?.version !== e.version ||
        (manual && !records.get(e.id)?.bodyCached),
    );
    let failed = 0,
      done = 0,
      stop = false;
    const total = queue.length;
    const report = () => syncDisplay("working", "문서 동기화 중", done.toLocaleString() + " / " + total.toLocaleString() + "개");
    if (total) report();
    async function worker() {
      while (queue.length && epoch === generation && !stop) {
        const e = queue.pop();
        const expected = e.version;
        try {
          const text =
            mode === "cloud"
              ? await (await Drive.media(e.id)).text()
              : (await read(e)).body;
          if (epoch !== generation) return;
          if (expected === e.version) {
            records.set(e.id, {
              ...extract(text),
              version: expected,
              bodyCached: true,
            });
            await storeBody(e, text, expected);
          }
        } catch (err) {
          failed++;
          if (err.status === 401 || err.status === 429) stop = true;
        }
        if (++done % 25 === 0) {
          report();
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: 4 }, worker));
      if (epoch !== generation) return;
      derive();
      await cache(snapshot(true));
      const invalid = [...records.values()].filter((r) => r.invalid).length;
      files();
      return { failed: failed + queue.length, invalid };
    } finally {
      building = false;
      controls();
    }
  }
  function searchOptions() {
    const keys = new Set();
    for (const record of records.values())
      for (const key of Object.keys(record.properties || {})) keys.add(key);
    return {
      keys: [...keys].sort(collator.compare),
      complete: records.size === docs.size,
      count: records.size,
      total: docs.size,
    };
  }
  function matches(e, q, filters) {
    if (q && !tidy(title(e)).includes(q)) return false;
    if (!filters) return true;
    if (filters.hits && !filters.hits.has(e.id)) return false;
    if (filters.modifier || filters.dateField) {
      if (e.capabilities?.canDownload !== true) return false;
      if (filters.modifier && !tidy(e.lastModifyingUser?.displayName || "").includes(tidy(filters.modifier))) return false;
      if (filters.dateField) {
        const day = driveDay(e[filters.dateField]);
        if (!day || (filters.from && day < filters.from) || (filters.to && day > filters.to)) return false;
      }
    }
    const folder = tidy(e.path.split("/").slice(0, -1).join("/"));
    if (filters.folder && !folder.includes(tidy(filters.folder))) return false;
    if (filters.key) {
      const values = records.get(e.id)?.properties;
      if (!values || !Object.hasOwn(values, filters.key) ||
          !tidy(String(values[filters.key])).includes(tidy(filters.value))) return false;
    }
    if (filters.link && ![...(outgoing.get(e.id) || [])].some((id) =>
        tidy(title(docs.get(id))).includes(tidy(filters.link)))) return false;
    if (filters.orphan && (records.size !== docs.size ||
        incoming.has(e.id) || outgoing.get(e.id)?.size)) return false;
    return true;
  }
  const driveDayFormat = new Intl.DateTimeFormat("sv-SE", {
    timeZone:"Asia/Seoul", year:"numeric", month:"2-digit", day:"2-digit"
  });
  function driveDay(time) {
    const ms = Date.parse(time);
    return Number.isFinite(ms) ? driveDayFormat.format(ms) : "";
  }
  const graphView = createGraphView({docs, incoming, outgoing, records, title,
    selected:()=>current?.id, open:e=>openDoc(e)});
  $("exportIndex").onclick = () => {
    if (records.size !== docs.size || building)
      return message("먼저 동기화를 완료하세요.");
    downloadBlob(
      new Blob([JSON.stringify(snapshot())], { type: "application/json" }),
      "index.json",
    );
  };
  return {
    init,
    linkSuggestions,
    title,
    prepareBindings,
    boundId,
    cache,
    openBody,
    clearAccount,
    dropRevoked,
    forget,
    bodyKey,
    remember,
    refreshPaths,
    registerCreated(e) {
      docs.set(e.id,e);
      derive();
    },
    updateLinkVisibility,
    matches,
    searchOptions,
    get centralized() { return mode === "cloud"; },
    refreshCentral,
    get centralUpdated() { return centralUpdated; },
    get total() { return docs.size; },
    get coverage() { return {count:records.size,total:docs.size,complete:records.size===docs.size}; },
    get complete() { return records.size === docs.size; },
    build,
    get building() {
      return building;
    },
  };
})();
