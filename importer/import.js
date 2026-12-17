const {NotionImporter, WebPickedFile, ImportContext, MemoryVault, browserApp, DEFAULT_DATA}=ObsidianImporter;
const status=document.getElementById('status');

function archiveLayout(info){
  // Keep ZIP paths intact for relative source URLs. Only change output paths.
  const original=info.getPathForFile.bind(info);
  const wrapper='개인 페이지 & 공유된 페이지/';
  const pagesById=new Map(Object.entries(info.idsToFileInfo).map(([id,file])=>
    [id.replaceAll('-','').toLowerCase(),file]));
  const parentCounts=new Map([...pagesById.values()].map(file=>[file,file.parentIds.length]));
  const bareId=/^[0-9a-f]{32}$/i;
  info.getPathForFile=file=>{
    const source=file.path.startsWith(wrapper) ? file.path.slice(wrapper.length) : file.path;
    const parents=source.split('/').slice(0,-1);
    if(!parents.some(part=>bareId.test(part))){
      const path=original(file);
      return file.path.startsWith(wrapper) && path.startsWith(wrapper) ? path.slice(wrapper.length) : path;
    }

    // The upstream ID-only resolver drops ordinary folders in mixed paths.
    // Walk the ZIP segments instead, preserving each named ancestor in place.
    const folders=[];
    for(const part of parents){
      const match=part.match(/(?:^|\s)([0-9a-f]{32})$/i);
      const page=match && pagesById.get(match[1].toLowerCase());
      if(!page && bareId.test(part))continue;
      const name=(page ? page.title : part.replace(/\s+[0-9a-f]{32}$/i,'')).replace(/[. ]+$/,'');
      if(name)folders.push(name);
    }
    // The importer can append the page's own ID for its folder-note layout.
    const last=file.parentIds.at(-1);
    if(last && file.parentIds.length>parentCounts.get(file) && pagesById.get(last.toLowerCase())===file)
      folders.push(file.title.replace(/[. ]+$/,''));
    return folders.length ? folders.join('/')+'/' : '';
  };
  const notePath=info.getPathForFile;
  const assets=info.pathsToAttachmentInfo || {};
  const owners=new Map();
  const order=new Intl.Collator('ko',{numeric:true});
  const compare=(a,b)=>a.split('/').length-b.split('/').length || order.compare(a,b) || (a<b?-1:a>b?1:0);
  // Match source URLs before folders are flattened or renamed. Never guess by basename.
  const paths=new Map();
  for(const path of Object.keys(assets)){
    const key=path.normalize('NFC');
    paths.set(key,paths.has(key)?null:path);
  }
  info.resolveAsset=(source,href)=>{
    if(!href || /^(?:[a-z]+:|\/\/|#)/i.test(href))return;
    const raw=href.split(/[?#]/)[0];
    let decoded;
    try{decoded=decodeURIComponent(raw)}catch{decoded=raw}
    for(const ref of new Set([decoded,raw])){
      const parts=ref.startsWith('/')?[]:source.split('/').slice(0,-1);
      for(const part of ref.split('/')){
        if(part==='..')parts.pop();
        else if(part && part!=='.')parts.push(part);
      }
      const path=parts.join('/');
      if(Object.hasOwn(assets,path))return path;
      const match=paths.get(path.normalize('NFC'));
      if(match)return match;
    }
  };
  for(const page of pagesById.values()){
    for(const ref of page.assetRefs || []){
      const path=info.resolveAsset(page.path,ref);
      if(!path)continue;
      const asset=assets[path];
      if(!owners.has(asset))owners.set(asset,new Set());
      owners.get(asset).add(page);
    }
    delete page.assetRefs;
  }
  // Resolve after the importer has finalized page folder names.
  info.getPathForFile=file=>{
    const refs=owners.get(file);
    return refs ? Array.from(refs,notePath).sort(compare)[0] : notePath(file);
  };
  const sources=new Map([...pagesById.values()].map(page=>[page.path,page]));
  info.assetLink=(source,asset)=>relativeAsset(notePath(sources.get(source))+'note.md',
    asset.targetParentFolder+asset.nameWithExtension);
  info.attachmentPath='./';
  return {shared:[...owners.values()].filter(set=>set.size>1).length,
    unlinked:Object.keys(assets).length-owners.size};
}

function relativeAsset(source,target){
  const from=source.split('/').slice(0,-1), to=target.replace(/^\//,'').split('/');
  while(from.length && from[0]===to[0]){from.shift();to.shift()}
  return (from.length?'../'.repeat(from.length):'./')+to.join('/');
}

function outputParts(path){
  const parts=path.replace(/^\//,'').split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'||p.includes('\\')||p.startsWith('.')))
    throw Error('잘못된 출력 경로: '+path);
  return parts;
}

// Check each existing destination directory only once, before streaming any payload.
async function checkOutput(root,info){
  const files=Object.values(info.idsToFileInfo).map(page=>info.getPathForFile(page)+page.title+'.md');
  for(const asset of Object.values(info.pathsToAttachmentInfo))
    files.push(asset.targetParentFolder+asset.nameWithExtension);
  const key=name=>name.normalize('NFC').toLowerCase();
  const directories=new Map(), planned=new Map();
  for(const path of files){
    const parts=outputParts(path);
    let folder=root, prefix='';
    for(let i=0;i<parts.length;i++){
      const name=key(parts[i]), last=i===parts.length-1;
      if(folder && !directories.has(prefix)){
        const entries=new Map();
        for await(const [n,handle] of folder.entries())entries.set(key(n),handle);
        directories.set(prefix,entries);
      }
      folder=directories.get(prefix)?.get(name);
      prefix+='/'+name;
      if(folder && (last || folder.kind!=='directory'))
        throw Error('같은 경로가 이미 있습니다. 다른 저장 폴더를 선택하세요. '+path);
      if(planned.has(prefix) && (last || planned.get(prefix)==='file'))
        throw Error('변환 경로 충돌: '+path);
      planned.set(prefix,last?'file':'folder');
    }
  }
}

async function writeFile(root,path,data){
  const parts=outputParts(path);
  const name=parts.pop();let folder=root;
  for(const part of parts)folder=await folder.getDirectoryHandle(part,{create:true});
  try{
    await folder.getFileHandle(name);
    throw Error('같은 파일이 이미 있습니다: '+path);
  }catch(e){if(e.name!=='NotFoundError')throw e}
  const file=await folder.getFileHandle(name,{create:true});
  const stream=await file.createWritable();
  try{await stream.write(data);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}
}

async function importArchive(zip,root){
  let stats;
  const assets=new Set();
  const vault=new MemoryVault();
  const app=browserApp(vault);
  // Keep explicit attachment paths and extensions, including for attached Markdown.
  const normalLink=app.fileManager.generateMarkdownLink;
  app.fileManager.generateMarkdownLink=(file,source,fragment,alias)=>
    assets.has(file.path)
      ? '[['+relativeAsset(source,file.path)+(fragment||'')+(alias&&alias!==file.name?'|'+alias:'')+']]'
      : normalLink(file,source,fragment,alias);
  const normalPath=app.metadataCache.fileToLinktext;
  app.metadataCache.fileToLinktext=(file,...args)=>assets.has(file.path)?relativeAsset(args[0],file.path):normalPath(file,...args);
  // Keep metadata in the resolver, but flush each payload to disk immediately.
  const createBinary=vault.createBinary.bind(vault);
  vault.createBinary=async(path,data,options)=>{
    assets.add(path);
    await writeFile(root,path,data);
    const file=await createBinary(path,new ArrayBuffer(0),options);file.stat.size=data.byteLength;return file;
  };
  const host={sourceEl:null,optionsEl:null,outputEl:null,importerId:'notion',abortController:new AbortController(),
    plugin:{loadData:async()=>({...DEFAULT_DATA}),saveData:async()=>{},registerAuthCallback(){}}};
  const importer=new NotionImporter(app,host);
  await importer.ready;importer.outputLocation='';importer.attachmentLocation={mode:'note',path:''};
  importer.configureArchive=async info=>{
    stats=archiveLayout(info);
    vault.config.set('attachmentFolderPath','./');
  };
  importer.checkOutput=info=>checkOutput(root,info);
  importer.files=[new WebPickedFile(zip)];
  const ctx=new ImportContext();
  ctx.onProgress=(done,total)=>{if(done%50===0||done===total)status.textContent='변환 중 · '+done+' / '+total};
  importer.indexImportedNotes();
  await importer.import(ctx);await importer.finalizeMarkdownOutput(ctx);
  const navigation = archiveNavigation(vault.contents);
  for(const [path,content] of vault.contents){
    if(typeof content==='string')await writeFile(root,path,navigation.changes.get(path) ?? content);
  }
  return '저장 위치 · '+(root.name||'선택한 폴더')+'\n문서 '+ctx.notes+'개 · 첨부 '+ctx.attachments+'개 · 실패 '+ctx.failed.length+'개 · 건너뜀 '+ctx.skipped.length+'개'
    +(stats?'\n공유 첨부 '+stats.shared+'개 · 참조를 찾지 못한 첨부 '+stats.unlinked+'개':'')
    +ctx.log.filter(e=>e.outcome!=='message').map(e=>'\n'+e.name+' — '+String(e.reason||e.outcome)).join('')
    +'\n내부 링크 복구 '+navigation.repaired+'개 · 원본 링크 유지 '+navigation.unresolved.length+'개'
    +navigation.unresolved.map(item=>'\n'+item.path+' — '+item.reason+' — '+item.url).join('');
}
document.getElementById('start').onclick=async function(){
  const zip=document.getElementById('zip').files[0];
  if(!zip){status.textContent='먼저 노션 HTML ZIP 파일을 선택하세요.';return}
  if(!window.showDirectoryPicker){status.textContent='데스크톱 Chrome 또는 Edge에서 여세요.';return}
  this.disabled=true;
  try{
    const parent=await showDirectoryPicker({mode:'readwrite'});
    status.textContent='ZIP 확인 중…';
    status.textContent=await navigator.locks.request('gd-notion-import',()=>importArchive(zip,parent));
  }catch(e){status.textContent=e.name==='AbortError'?'취소했습니다.':'변환 중단 · '+e.message}
  finally{this.disabled=false}
};
