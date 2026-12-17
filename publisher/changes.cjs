// Cursor and metadata are committed together in the publisher's local cache.
const {createHash} = require("node:crypto");
const {fetchMetadata} = require("./metadata.cjs");

async function synchronize({drive,token,previous,docs,request=fetch}) {
  const shared = {driveId:drive,supportsAllDrives:true};
  async function get(resource,parameters) {
    const res = await request("https://www.googleapis.com/drive/v3/"+resource+"?"+new URLSearchParams(parameters),{
      headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(30000)
    });
    if (!res.ok) throw Object.assign(Error("Drive "+resource+" HTTP "+res.status),{status:res.status});
    return res.json();
  }
  const {user} = await get("about",{fields:"user(permissionId)"});
  if (!user?.permissionId) throw Error("Drive account unavailable.");
  const account = createHash("sha256").update(user.permissionId).digest("hex");
  const cursor = previous?.changes;
  const canResume = cursor?.account===account && previous.driveId===drive && cursor.page &&
    previous.documents.every(d=>d.drive?.version && d.sha);
  async function replay(files,page,mode) {
    let count=0;
    const visited=new Set();
    for (;;) {
      if (!page || visited.has(page)) throw Error("Invalid Drive change cursor.");
      visited.add(page);
      const result=await get("changes",{...shared,pageToken:page,includeItemsFromAllDrives:true,
        includeRemoved:true,pageSize:1000,
        fields:"nextPageToken,newStartPageToken,changes(changeType,fileId,removed,file(id,driveId,trashed,sha256Checksum,createdTime,modifiedTime,mimeType,version,size))"});
      if (!Array.isArray(result.changes)) throw Error("Incomplete Drive changes.");
      for (const c of result.changes) {
        const f=c.file;
        count++;
        if (c.changeType!=="file" || !c.fileId || f?.mimeType==="application/vnd.google-apps.folder") return null;
        if (c.removed || f?.trashed || (f?.driveId && f.driveId!==drive)) files.delete(c.fileId);
        else if (!f || f.id!==c.fileId) return null;
        else if (f.sha256Checksum) files.set(f.id,f);
        else files.delete(f.id);
      }
      if (result.nextPageToken) {page=result.nextPageToken;continue;}
      if (!result.newStartPageToken) throw Error("Missing final Drive change cursor.");
      if (docs.some(d=>!files.has(d.id))) return null;
      return {files,mode,count,cursor:{account,page:result.newStartPageToken}};
    }
  }
  if (canResume) {
    const files=new Map(previous.documents.map(d=>[d.id,{...d.drive,id:d.id,sha256Checksum:d.sha}]));
    try {
      const delta=await replay(files,cursor.page,"delta");
      if (delta) return delta;
    } catch(err) {
      if (![400,410].includes(err.status)) throw err;
    }
  }
  // Start before listing. Changes during the listing are replayed on the next run.
  const {startPageToken:page}=await get("changes/startPageToken",shared);
  if (!page) throw Error("Missing initial Drive change cursor.");
  const files=await fetchMetadata(drive,token,request);
  return {files,mode:"full",count:null,cursor:{account,page}};
}
module.exports = {synchronize};
