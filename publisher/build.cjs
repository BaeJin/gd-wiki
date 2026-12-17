// Single Windows publisher. Never ship this job, credentials or source data to public/.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {scan,driveId,hash,store}=require("../shared/scan.cjs");
const {pack}=require("../shared/index-format.cjs");
const graphLayout = require("../public/graph-layout.js");
const selectHome = require("./home.cjs");
function resolveMount() {
  const arg = process.argv.indexOf("--drive");
  if (arg>=0 && (!process.argv[arg+1] || process.argv[arg+1].startsWith("--"))) throw Error("Specify a drive path.");
  if (arg >= 0) return path.resolve(process.argv[arg+1]);
  throw Error("Specify --drive and the shared drive path.");
}
async function main() {
  const rebuild=process.argv.includes("--rebuild");
  if (rebuild && !process.argv.includes("--drive")) throw Error("--rebuild requires --drive.");
  const mount = resolveMount();
  const publish = process.argv.includes("--publish");
  const {documents,drive,settings,settingsData,config,output,prior,original,cache,
    deferred,parsed,remote,checkSettings,sync,health,warning} = await scan(mount,{
      rebuild,verify:rebuild || process.argv.includes("--verify"),token:process.env.GD_DRIVE_METADATA_TOKEN
    });
  const home = selectHome(documents, settingsData.wiki ?? {});
  const {points,clusters} = graphLayout.clustered(documents.map(d=>d.id),
    documents.flatMap(d=>d.bindings.map(([,target])=>[d.id,target])));
  documents.forEach((d,i)=>{ d.position=points[i]; d.cluster=clusters[i]; });
  const portable=pack(documents);
  const fingerprint = hash(JSON.stringify(portable));
  const changed = rebuild || prior.format !== 2 || prior.driveLinks !== 1 || prior.attachmentLinks !== 1 || prior.fingerprint !== fingerprint ||
    !Array.isArray(prior.documents) || hash(JSON.stringify(prior.documents)) !== fingerprint;
  const bytes = changed ? Buffer.from(JSON.stringify({format:2,driveLinks:1,attachmentLinks:1,driveId:drive,fingerprint,
    updated:new Date().toISOString(),documents:portable})) : original;
  if (publish) {
    checkSettings();
    if (changed) {
      if (fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink()) throw Error("Invalid index path.");
      fs.writeFileSync(output,bytes,{flag:original?"w":"wx"});
      if (!fs.readFileSync(output).equals(bytes)) throw Error("Publication incomplete.");
    }
    // Initialize once. Subsequent publishes respect the configured home.
    if (home.status === "selected") {
      const next = {...settingsData, wiki:{...settingsData.wiki, home:home.id}};
      const bytes = Buffer.from(JSON.stringify(next,null,2) + "\n");
      if (fs.lstatSync(settings).isSymbolicLink() || driveId(mount) !== drive ||
          !fs.readFileSync(settings).equals(config))
        throw Error("Settings changed before saving home.");
      fs.writeFileSync(settings,bytes);
      if (!fs.readFileSync(settings).equals(bytes)) throw Error("Home update incomplete.");
    }
    fs.mkdirSync(store,{recursive:true});
    const local={driveId:drive,fingerprint,localHash:hash(JSON.stringify(documents)),documents,changes:sync?.cursor,
      suggestions:health.pending,deferred:[...deferred]};
    const temp=cache+"."+crypto.randomUUID()+".tmp";
    fs.writeFileSync(temp,JSON.stringify(local),{flag:"wx"});
    fs.renameSync(temp,cache);
    fs.writeFileSync(path.join(store,drive+".last"),String(Date.now()));
  }
  console.log(JSON.stringify({
    rebuild,warning,count:documents.length, parsed, driveMetadata:remote ? "api" : "desktop",
    inventory:sync?.mode ?? "desktop",changeEvents:sync?.count ?? null,
    unavailableDriveIds:health.unavailable,repairCandidates:health.pending.length,
    bindings:documents.reduce((sum,e)=>sum+e.bindings.length,0),
    bytes:bytes.length, written:publish && changed,
    home, homeWritten:publish && home.status === "selected"
  }));
}
module.exports = {scan,driveId,hash};
if (require.main === module) main().catch(e=>{console.error(e.code || e.name, e.message?.split("M:")[0]);process.exitCode=1;});
