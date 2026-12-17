// The desktop mount alone cannot attest to Drive creation dates or user identity.
// Only explicitly supplied short-lived credentials are used; never copy them into config.
async function fetchMetadata(driveId, token, request = fetch) {
  if (!token) return null;
  const args = new URLSearchParams({
    corpora:"drive", driveId, includeItemsFromAllDrives:true, supportsAllDrives:true,
    pageSize:1000, q:"trashed = false",
    fields:"nextPageToken,incompleteSearch,files(id,sha256Checksum,createdTime,modifiedTime,mimeType,version,size)"
  });
  const files = new Map();
  for (;;) {
    const res = await request("https://www.googleapis.com/drive/v3/files?" + args, {
      headers:{Authorization:"Bearer " + token}, redirect:"error", signal:AbortSignal.timeout(30000)
    });
    if (!res.ok) throw Error("Drive metadata request failed (" + res.status + ")");
    const page = await res.json();
    if (page.incompleteSearch || !Array.isArray(page.files)) throw Error("Incomplete Drive metadata.");
    for (const f of page.files) if (f.sha256Checksum) files.set(f.id, f);
    if (!page.nextPageToken) return files;
    args.set("pageToken", page.nextPageToken);
  }
}

function snapshot(file, stat, sha, previous) {
  const local = {size:String(stat.size), syncedModifiedTime:new Date(stat.mtimeMs).toISOString()};
  if (!file) {
    if (previous?.sha === sha && previous.drive?.syncedModifiedTime === local.syncedModifiedTime &&
        previous.drive.version) file = previous.drive;
    else return local;
  } else if (file.sha256Checksum !== sha) {
    throw Error("Drive metadata and synced file differ. Wait for sync before publishing.");
  }
  // Never spread the full API response into the shared index.
  return {...local, createdTime:file.createdTime, modifiedTime:file.modifiedTime,
    mimeType:file.mimeType, version:file.version};
}
module.exports = {fetchMetadata, snapshot};
