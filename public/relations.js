// The browser and the central writer must parse and resolve links identically.
function makeRelations(md, jsyaml) {
  const tidy = (s) => s.normalize("NFC").toLowerCase();
  const byPath = new Map(), byTitle = new Map(), bySuffix = new Map(), byId = new Map();
  let fallback=()=>undefined;
  const driveUrl = id => "https://drive.google.com/open?id=" + encodeURIComponent(id);
  function driveId(target) {
    if (!/^https:\/\/drive\.google\.com\//i.test(target)) return null;
    try {
      const url = new URL(target);
      const ids = url.searchParams.getAll("id");
      const id = url.pathname === "/open" && ids.length === 1 ? ids[0] :
        url.pathname.match(/^\/file\/d\/([\w-]+)(?:\/view)?\/?$/)?.[1];
      return id && /^[\w-]+$/.test(id) ? id : null;
    } catch { return null; }
  }
  function index(entries) {
  byId.clear();
  byPath.clear();
  bySuffix.clear();
  byTitle.clear();
  fallback = makeRelations.legacy.lookup(entries);
  function add(map, key, e) {
    key = tidy(key);
    map.set(key, map.has(key) ? null : e);
  }
  for (const e of entries) {
    if (!e.linkOnly && /\.md$/i.test(e.path) && e.capabilities?.canDownload !== false)
      byId.set(e.id,e);
    add(byPath, e.path, e);
    // Imports often omit one or more leading folders. Never guess between duplicates.
    for (let i = e.path.indexOf("/"); i >= 0; i = e.path.indexOf("/", i + 1)) {
      const suffix = e.path.slice(i + 1);
      if (suffix.includes("/")) add(bySuffix, suffix, e);
    }
    add(byTitle, e.path.split("/").pop().replace(/\.md$/i, ""), e);
  }
  }
function resolvePath(target, source) {
  if (/^https?:/i.test(target)) return byId.get(driveId(target)) || null;
  const strip = target.split("#")[0];
  let decoded;
  try {
    decoded = decodeURIComponent(strip);
  } catch {
    // A literal percentage in a wiki title (e.g. "성장 10%") is not a URL escape.
    decoded = strip;
  }
  const find = (path) => byPath.get(tidy(path));
  const parts = (source?.path || "").split("/").slice(0, -1);
  for (const p of decoded.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  for (const path of [parts.join("/"), decoded]) {
    const hit = find(path) || find(path + ".md");
    if (hit) return hit;
  }
  const relative = decoded.replace(/^\/+/, "");
  if (relative.includes("/")) {
    for (const key of [tidy(relative), tidy(relative + ".md")]) {
      if (byPath.has(key)) return byPath.get(key);
      if (bySuffix.has(key)) return bySuffix.get(key);
    }
  }
  const title = tidy(relative.split("/").pop().replace(/\.md$/i, ""));
  if (!relative.includes("/") && byTitle.has(title)) return byTitle.get(title);
  const candidate=fallback(relative);
  if (candidate!==undefined) return candidate && byId.has(candidate.id) ? candidate : null;
  return byTitle.get(title) || null;
}
md.inline.ruler.before("link", "obsidian-link", (state, silent) => {
  const match = /^(!?)\[\[([^\]\n]+)\]\]/.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const [target, alias] = match[2].split("|");
    const t = state.push("wikilink", "", 0);
    t.meta = { target, label: alias || target, embed: !!match[1] };
  }
  state.pos += match[0].length;
  return true;
});
  function extract(body) {
    const front = body.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    let properties = {},
      invalid = false;
    if (front)
      try {
        const yaml = jsyaml.load(front[1], { schema: jsyaml.JSON_SCHEMA });
        if (yaml && typeof yaml === "object" && !Array.isArray(yaml)) {
          for (const [key, value] of Object.entries(yaml)) {
            if (["__proto__", "constructor", "prototype"].includes(key))
              continue;
            if (value === null || typeof value !== "object")
              properties[key] = value;
            else if (Array.isArray(value))
              properties[key] = value.filter((v) => typeof v !== "object");
          }
        }
      } catch {
        invalid = true;
      }
    const refs = new Set();
    for (const block of md.parse(body.slice(front?.[0].length || 0), {})) {
      for (const token of block.children || []) {
        const target =
          token.meta?.target || token.attrGet("href") || token.attrGet("src");
        const id = (token.type === "link_open" || token.type === "image") && driveId(target);
        if (id) refs.add(driveUrl(id));
        else if (target && !/^(?:[a-z]+:|#|\/\/)/i.test(target)) refs.add(target);
      }
    }
    return { properties, refs: [...refs], invalid };
  }
  return { index, byPath, resolvePath, extract, driveUrl, driveId };
}
makeRelations.canonicalId = ref => /^https:\/\/drive\.google\.com\/open\?id=([\w-]+)$/.exec(ref)?.[1];
makeRelations.legacy = typeof module!=="undefined" ? require("./legacy-names.js") : LegacyNames;
makeRelations.compact = makeRelations.legacy.compact;
// The publisher and web client apply the same drive-relative path rules.
makeRelations.policy = function policy(config) {
  const data = config?.index ?? config;
  const invalid = () => { throw Error(".index/config.json의 갱신 주기와 경로를 확인하세요."); };
  if (!data || !Number.isSafeInteger(data.refreshMinutes) || data.refreshMinutes < 0) invalid();
  const normalize = path => path.normalize("NFC").toLowerCase();
  function paths(items = []) {
    if (!Array.isArray(items)) invalid();
    return items.map(item => {
      if (typeof item !== "string") invalid();
      const path = normalize(item.replaceAll("\\","/").replace(/\/+$/, ""));
      if (!path.trim() || /[:*?]/.test(path) ||
          path.split("/").some(part => !part || part === "." || part === "..")) invalid();
      return path;
    });
  }
  const include = paths(data.includePaths), exclude = paths(data.excludePaths);
  return {
    refreshMinutes:data.refreshMinutes,
    allows(path, directory = false) {
      path = normalize(path);
      const matches = rule => path === rule || path.startsWith(rule + "/");
      if (path.split("/").includes(".index") || exclude.some(matches)) return false;
      return !include.length || include.some(matches) ||
        (directory && include.some(rule => rule.startsWith(path + "/")));
    },
  };
};
if (typeof module !== "undefined") module.exports = makeRelations;
