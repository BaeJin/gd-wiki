// Poll only the policy on this PC. A zero interval never starts the publisher.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { policy } = require("../public/relations.js");
const store = path.join(process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(require("node:os").homedir(), ".cache"), "GDWiki");
function tick(mount,now=Date.now(),run=execFileSync) {
  const config = fs.readFileSync(path.join(mount,".index","config.json"),"utf8");
  const {refreshMinutes} = policy(JSON.parse(config.replace(/^\uFEFF/,"")));
  if (!refreshMinutes) return "manual";
  const id = fs.readFileSync(mount+":user.drive.id","utf8").trim();
  if (!/^[\w-]+$/.test(id) || id.startsWith("local-")) throw Error("Check Drive sync.");
  const stamp=path.join(store,id+".last");
  const last=fs.existsSync(stamp) ? Number(fs.readFileSync(stamp,"utf8")) : 0;
  if (last && now-last < refreshMinutes*60000) return "waiting";
  const result=run(process.execPath,[path.join(__dirname,"build.cjs"),"--drive",mount,"--publish"],
    {windowsHide:true,encoding:"utf8",timeout:1800000});
  fs.writeFileSync(path.join(store,"last-run.log"),new Date().toISOString()+" "+result);
  return "published";
}
module.exports = tick;
if (require.main===module) {
  const mount = path.resolve(process.argv[2]);
  function check() {
    try {
      const status=tick(mount);
      if (process.argv.includes("--once")) console.log(status);
    } catch(e) {
      fs.writeFileSync(path.join(store,"watch-error.log"),new Date().toISOString()+" "+e.message);
      if (process.argv.includes("--once")) process.exitCode=1;
    }
  }
  check();
  if (!process.argv.includes("--once")) setInterval(check,60000);
}
