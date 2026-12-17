// A missing ID can mean a different scope or lost access. Never infer deletion.
function inspect(documents,previous,rules,driveId,seen) {
  const current=new Map(documents.map(d=>[d.id,d]));
  const old=new Map((previous?.documents||[]).map(d=>[d.id,d]));
  const missing=new Map(),byPath=new Map(),byHash=new Map();
  function add(map,key,d) {
    if (!map.has(key)) map.set(key,[]);
    map.get(key).push(d);
  }
  let active=0;
  for (const doc of documents) {
    add(byPath,doc.path,doc);
    add(byHash,doc.sha,doc);
    for (const ref of doc.refs) {
      const id=driveId(ref);
      if (!id || (seen.has(id) && !current.has(id))) continue;
      if (current.has(id)) {active++;continue;}
      if (!missing.has(id)) missing.set(id,{id,sources:[],candidates:[]});
      missing.get(id).sources.push(doc.id);
    }
  }
  // Only active candidate pairs survive publication. No deleted file records.
  const pending=[];
  const carried=new Map();
  for (const pair of previous?.suggestions||[]) add(carried,pair.from,pair);
  for (const issue of missing.values()) {
    const before=old.get(issue.id);
    const propose=(d,reason)=>{
      if (!d || issue.candidates.some(x=>x.id===d.id)) return;
      issue.candidates.push({id:d.id,path:d.path,reason});
      pending.push({from:issue.id,to:d.id,reason});
    };
    if (before && rules.allows(before.path)) {
      for (const d of byPath.get(before.path)||[]) propose(d,d.sha===before.sha?"path+sha":"path");
      // A template or an empty note can match thousands of unrelated documents.
      const same=byHash.get(before.sha)||[];
      if (same.length===1) propose(same[0],"sha");
      if (same.length>1) issue.ambiguousHashes=same.length;
    } else if (!before) {
      for (const p of carried.get(issue.id)||[]) {
        const d=current.get(p.to),last=old.get(p.to);
        if (d && last && d.sha===last.sha && d.path===last.path &&
            (p.reason!=="sha" || byHash.get(d.sha)?.length===1)) propose(d,p.reason);
      }
    }
  }
  return {active,unavailable:missing.size,issues:[...missing.values()],pending};
}
module.exports={inspect};
