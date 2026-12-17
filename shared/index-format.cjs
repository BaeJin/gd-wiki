// Keep format 2 readable by existing web clients. Direct ID links already live in refs.
const {canonicalId}=require("../public/relations.js");
function pack(documents) {
  return documents.map(({stamp,bindings,invalid,drive,...rest})=>{
    const {syncedModifiedTime,...metadata}=drive || {};
    return {...rest,drive:metadata,...(invalid ? {invalid:true} : {}),
      bindings:bindings.filter(([ref,id])=>canonicalId(ref)!==id)};
  });
}

function readIndex(raw,drive,recover) {
  if (!raw) return {prior:{}};
  let data;
  try { data=JSON.parse(raw.toString("utf8").replace(/^\uFEFF/,"")); }
  catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  if (data?.driveId && data.driveId!==drive) throw Error("Wrong drive index.");
  const usable=data?.driveId===drive && Array.isArray(data.documents) &&
    new Set(data.documents.map(d=>d?.id)).size===data.documents.length &&
    data.documents.every(d=>typeof d?.id==="string" && (data.format!==2 ||
      (typeof d.path==="string" && typeof d.sha==="string" && Array.isArray(d.refs) &&
       d.refs.every(r=>typeof r==="string"))) && Array.isArray(d.bindings) &&
      d.bindings.every(b=>Array.isArray(b) && b.length===2 && b.every(v=>typeof v==="string")));
  if (usable) return {prior:data};
  if (!recover) throw Error("Invalid index.json. Preview recovery with --drive <path> --rebuild.");
  return {prior:{},warning:"기존 색인을 읽을 수 없어 과거 경로 연결과 복구 후보를 모두 보존하지 못할 수 있습니다."};
}
module.exports={pack,readIndex};
