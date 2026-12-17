const fs = require("node:fs");
const path = require("node:path");
const {scan,driveId,hash} = require("../shared/scan.cjs");
const {fetchMetadata} = require("../publisher/metadata.cjs");


async function link(mount,{apply=false,token,readId=driveId,request=fetch,mode="convert",from,to}={}) {
  if (!["check","convert","attachments","repair"].includes(mode) || (mode==="check" && apply))
    throw Error("Invalid Linker mode.");
  if (apply && !token) throw Error("적용하려면 GD_DRIVE_LINKER_TOKEN이 필요합니다.");
  const {documents,entries,drive,checkSettings,checkScope,health,warning} = await scan(mount,{verify:true,readId,checkOnly:mode==="check"});
  checkSettings();
  if (mode==="check") return {warning,documents:documents.length,active:health.active,
    unavailable:health.unavailable,issues:health.issues,written:0};
  const repairing=mode==="repair";
  if (repairing && !health.issues.some(issue=>issue.id===from && issue.candidates.some(c=>c.id===to)))
    throw Error("현재 확인된 후보가 아닙니다. --check로 다시 확인하세요.");
  const assets=mode==="attachments";
  const plan = repairing ? require("./repair.cjs")(from,to) :
    assets ? require("./attachments.cjs")(entries) : require("../migration/drive-markdown.cjs")(documents);
  const byId = new Map((assets ? entries : documents).map(d=>[d.id,d]));
  const file = d=>path.join(mount,d.path);
  const summary = {documents:documents.length,files:0,links:0,skipped:{},written:0};
  if (assets) summary.sources=[];
  if (repairing) Object.assign(summary,{from,to,sources:[]});
  const jobs = [];
  function read(d) {
    const raw = fs.readFileSync(file(d));
    if (hash(raw)!==d.sha || readId(file(d))!==d.id) throw Error("동기화 상태가 변경되었습니다. " + d.path);
    return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);
  }
  for (const d of documents) {
    if (repairing && !d.refs.includes("https://drive.google.com/open?id="+from)) continue;
    if (!repairing && !d.refs.some(ref=>!/^https?:/i.test(ref))) continue;
    const result = plan(d,read(d));
    for (const [reason,n] of Object.entries(result.stats))
      summary.skipped[reason]=(summary.skipped[reason]||0)+n;
    if (!result.edits.length) continue;
    summary.files++;
    if (assets) summary.sources.push({path:d.path,links:result.edits.length});
    if (repairing) summary.sources.push({id:d.id,path:d.path});
    summary.links+=result.edits.length;
    jobs.push({d,targets:result.targets,digest:hash(result.body)});
  }
  if (!apply || !jobs.length) return summary;

  // Compare Drive's current bytes with the local scan before the first write.
  const remote = await fetchMetadata(drive,token,request);
  if (repairing) {
    if (remote.has(from) || remote.get(to)?.sha256Checksum!==byId.get(to).sha)
      throw Error("원래 대상이 다시 나타났거나 후보가 변경되었습니다.");
    const status=await request("https://www.googleapis.com/drive/v3/files/"+from+
      "?supportsAllDrives=true&fields=id,trashed,driveId",{
        headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(30000)
      });
    // A 404 can also mean lost access. Only the explicitly selected pair may be replaced.
    if (status.ok) {
      const original=await status.json();
      if (original.id!==from || original.trashed!==true) throw Error("원본에 접근 가능합니다. 이동 및 범위를 확인하세요.");
    } else if (status.status!==404) throw Error("Drive HTTP "+status.status);
  }
  for (const {d,targets} of jobs) {
    const live = remote.get(d.id);
    if (!live?.version || live.sha256Checksum!==d.sha || [...targets].some(id=>!remote.has(id)))
      throw Error("Drive와 동기화 후 다시 실행하세요. " + d.path);
  }
  async function api(url,options={}) {
    const res = await request("https://www.googleapis.com/"+url,{
      ...options,headers:{Authorization:"Bearer "+token,...options.headers},
      redirect:"error",signal:AbortSignal.timeout(45000)
    });
    if (!res.ok) throw Error("Drive HTTP "+res.status);
    return res.json();
  }
  checkSettings();
  for (const {d,targets,digest} of jobs) {
    try {
      const tag = await api("drive/v2/files/"+d.id+"?supportsAllDrives=true&fields=etag,version");
      if (!tag.etag || tag.version!==remote.get(d.id).version) throw Error("Drive 버전 변경");
      checkScope();
      for (const id of targets) {
        if (readId(file(byId.get(id)))!==id) throw Error("링크 대상 변경");
      }
      const {body} = plan(d,read(d));
      if (hash(body)!==digest) throw Error("변환 결과 변경");
      const saved = await api("upload/drive/v2/files/"+d.id+
        "?uploadType=media&supportsAllDrives=true&newRevision=true&fields=id,version",{
          method:"PUT",headers:{"Content-Type":"text/markdown; charset=utf-8","If-Match":tag.etag},body
        });
      if (saved.id!==d.id || !saved.version) throw Error("저장 결과 확인 필요");
      summary.written++;
    } catch (err) {
      throw Error(d.path+" 처리 중단 (저장 확인 "+summary.written+"개). "+err.message);
    }
  }
  return summary;
}
module.exports = link;
if (require.main===module) {
  const [flag,mount,...options]=process.argv.slice(2);
  const apply=options.at(-1)==="--apply";
  if (apply) options.pop();
  const [action,from,to]=options;
  const valid=options.length===0 || (["--convert","--attachments"].includes(action) && options.length===1) || (action==="--check" && options.length===1 && !apply) ||
    (action==="--repair" && options.length===3 && [from,to].every(id=>/^[\w-]+$/.test(id)));
  if (flag!=="--drive" || !mount || mount.startsWith("--") ||
      !valid) {
    const help = flag==="--help" && mount===undefined;
    const print = help ? console.log : console.error;
    print('node linker/linker.cjs --drive "공유 드라이브 경로" --convert [--apply]');
    print('node linker/linker.cjs --drive "경로" --attachments [--apply]');
    print('node linker/linker.cjs --drive "경로" --check');
    print('node linker/linker.cjs --drive "경로" --repair OLD_ID NEW_ID [--apply]');
    print("기본은 읽기 전용 검사입니다. 전환은 --convert로 미리 봅니다. --apply는 GD_DRIVE_LINKER_TOKEN으로 원본을 수정합니다.");
    if (!help) process.exitCode=1;
  } else {
    // Keep explicit legacy --apply calls working during the CLI transition.
    if (!action && apply) console.error("기존 변환 명령입니다. 앞으로 --convert --apply를 사용하세요.");
    link(path.resolve(mount),{apply,mode:action?.slice(2) || (apply?"convert":"check"),from,to,token:process.env.GD_DRIVE_LINKER_TOKEN})
      .then(result=>console.log(JSON.stringify(result)))
      .catch(err=>{console.error(err.message);process.exitCode=1;});
  }
}
