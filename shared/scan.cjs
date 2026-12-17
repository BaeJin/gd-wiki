// Shared, read-only Windows Drive scan. Never ship this job, credentials or source data to public/.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const makeParser = () => require("../public/relations.js")(
  require("../public/vendor/markdown-it.js")({html:false,linkify:true}),
  require("../public/vendor/js-yaml.min.js")
);
const {readIndex} = require("./index-format.cjs");
const { policy } = require("../public/relations.js");
const metadata = require("../publisher/metadata.cjs");
const {synchronize} = require("../publisher/changes.cjs");
const {inspect} = require("../publisher/references.cjs");
const store = path.join(process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(require("node:os").homedir(), ".cache"), "GDWiki");
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
const driveId = file => fs.readFileSync(file + ":user.drive.id","utf8").trim();
// Linker uses the same scope and historical bindings without publishing anything.
async function scan(mount, {readId = driveId, verify = false, token, request, rebuild = false, checkOnly = false} = {}) {
  const parser = makeParser();
  const system = path.join(mount,".index");
  const settings = path.join(system,"config.json");
  const output = path.join(system,"index.json");
  const noSystem = checkOnly && !fs.readdirSync(mount).some(name=>name.toLowerCase()===".index");
  if (!noSystem && (fs.lstatSync(system).isSymbolicLink() || fs.lstatSync(settings).isSymbolicLink()))
    throw Error("Invalid Drive configuration location.");
  const config = noSystem ? null : fs.readFileSync(settings);
  const settingsData = noSystem ? {refreshMinutes:0} :
    JSON.parse(config.toString("utf8").replace(/^\uFEFF/,""));
  const options = settingsData.index ?? settingsData;
  const rules = policy(options);
  const drive = readId(mount);
  if (!/^[\w-]+$/.test(drive) || drive.startsWith("local-")) throw Error("Check Drive sync.");
  if (fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink()) throw Error("Invalid index path.");
  const original = fs.existsSync(output) ? fs.readFileSync(output) : null;
  const {prior,warning} = readIndex(original,drive,rebuild || checkOnly);
  const cache = path.join(store,drive+".json");
  let saved = null;
  try { saved=JSON.parse(fs.readFileSync(cache)); }
  catch (err) { if (err.code!=="ENOENT" && !(err instanceof SyntaxError)) throw err; }
  const intact = saved?.driveId === drive && Array.isArray(saved.documents) &&
    hash(JSON.stringify(saved.documents)) === (saved.localHash || saved.fingerprint);
  const trusted = intact && !rebuild && !!prior.fingerprint && saved.fingerprint === prior.fingerprint &&
    hash(JSON.stringify(prior.documents)) === prior.fingerprint;
  // Even a full reparse should retain known legacy pins when the index is damaged.
  const former = trusted || (intact && !prior.documents && !noSystem) ? saved : prior;
  const old = new Map((former.documents || []).map(e=>[e.id,e]));
  // Keep exact pins locally while a linked file is excluded from publication.
  const deferred = new Map(intact && !noSystem ? saved.deferred || [] : []);
  const entries = [], seen = new Set();
  let parsed = 0;
  function collect(dir) {
    for (const f of fs.readdirSync(dir,{withFileTypes:true})) {
      const file = path.join(dir,f.name);
      const relative = path.relative(mount,file).split(path.sep).join("/");
      if (f.isSymbolicLink() || !rules.allows(relative,f.isDirectory())) continue;
      if (f.isDirectory()) {
        collect(file);
        continue;
      }
      if (!f.isFile() || f.name === "desktop.ini" || f.name.startsWith("~$")) continue;
      const id = readId(file);
      if (id.startsWith("local-") || !/^[\w-]+$/.test(id) || seen.has(id)) throw Error("Drive sync pending.");
      seen.add(id);
      entries.push({id,file,path:relative});
    }
  }
  collect(mount);
  parser.index(entries);
  const docs = entries.filter(e=>/\.md$/i.test(e.path)).sort((a,b)=>a.id.localeCompare(b.id));
  if (!docs.length && (old.size || (rebuild && original)) && !options.includePaths?.length && !options.excludePaths?.length) throw Error("Drive unavailable or empty. Check mount.");
  const documents = [];
  const sync = token ? await synchronize({drive,token,docs,request,previous:trusted && !verify ? saved : null}) : null;
  const remote = sync?.files;
  let position = 0;
  async function worker() {
    while (position < docs.length) {
      const i = position++, e = docs[i], last = old.get(e.id);
      const stat = await fs.promises.stat(e.file);
      const stamp = [stat.size,stat.mtimeMs].join(":");
      let row = last;
      const reparse = rebuild || prior.driveLinks !== 1 || prior.attachmentLinks !== 1;
      if (reparse || !trusted || !last || last.stamp !== stamp || verify ||
          (remote && remote.get(e.id)?.sha256Checksum !== last.sha)) {
        const raw = await fs.promises.readFile(e.file);
        if (raw.length !== stat.size || (await fs.promises.stat(e.file)).mtimeMs !== stat.mtimeMs)
          throw Error("Document changed during read.");
        const sha = hash(raw);
        if (reparse || !trusted || !last || last.sha !== sha) {
          row = {id:e.id,sha,...parser.extract(raw.toString("utf8"))};
          parsed++;
        }
      }
      const pinned = new Map(last?.bindings || []);
      const hidden = new Map(deferred.get(e.id) || []);
      const keep = [];
      const bindings = [];
      for (const ref of row.refs) {
        const pin = parser.driveId(ref) ? undefined : pinned.get(ref);
        const direct=parser.driveId(ref);
        const id = direct ? (seen.has(direct) ? direct : undefined) :
          pin === "!unavailable" ? hidden.get(ref) || pin : pin || parser.resolvePath(ref,e)?.id;
        if (id && id !== "!unavailable" && !seen.has(id)) keep.push([ref,id]);
        if (id) bindings.push([ref,seen.has(id) ? id : "!unavailable"]);
      }
      if (keep.length) deferred.set(e.id,keep); else deferred.delete(e.id);
      if (remote && !remote.has(e.id)) throw Error("Drive metadata missing for an indexed file. Verify access and sync.");
      const driveInfo = metadata.snapshot(remote?.get(e.id),stat,row.sha,last);
      documents[i] = {id:e.id,sha:row.sha,properties:row.properties,drive:driveInfo,refs:row.refs,invalid:row.invalid,path:e.path,stamp,bindings};
    }
  }
  await Promise.all(Array.from({length:6},worker));
  const health=inspect(documents,former,rules,parser.driveId,seen);
  function checkScope() {
    if (readId(mount) !== drive || (noSystem ? fs.existsSync(system) : !fs.readFileSync(settings).equals(config)))
      throw Error("Drive or settings changed during scan.");
  }
  function checkSettings() {
    checkScope();
    if (original ? !fs.readFileSync(output).equals(original) : fs.existsSync(output))
      throw Error("Settings or index changed during scan.");
  }
  return {documents,entries,drive,settings,settingsData,config,output,prior,original,cache,
    deferred,parsed,remote,trusted,checkSettings,checkScope,sync,health,warning};
}
module.exports={scan,driveId,hash,store};
