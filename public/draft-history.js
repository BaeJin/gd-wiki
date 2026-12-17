// Per-tab draft history only. Drive remains the source of saved versions.
const DraftHistory=(()=>{
  const source=$("source"),yaml=$("yamlText"),writer=$("writer");
  const undo=$("draftUndo"),redo=$("draftRedo");
  const back=[],forward=[];
  let owner=null,text="",lastTime=0,rawBefore,composition=null,bytes=0;
  const selection=el=>({start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection});
  function clear(){
    owner=null;
    text="";
    back.length=forward.length=bytes=0;
    rawBefore=composition=null;
    boundary();
  }
  function boundary(){lastTime=-Infinity}
  function sync(){
    if(!current || owner!==current.id || (!editing && text!==source.value))clear();
    if(current && !owner){
      owner=current.id;
      text=source.value;
    }
    if(!editing)boundary();
    undo.disabled=busy || !editing || !back.length;
    redo.disabled=busy || !editing || !forward.length;
  }
  // A replacement of the smallest differing range avoids keeping a full
  // Markdown copy for every keystroke in a large document.
  function delta(a,b){
    let start=0,end=0;
    while(start<a.length && start<b.length && a[start]===b[start])start++;
    while(end<a.length-start && end<b.length-start && a[a.length-1-end]===b[b.length-1-end])end++;
    return {start,removed:a.slice(start,a.length-end),added:b.slice(start,b.length-end)};
  }
  function apply(value,step,reverse){
    const {start,removed,added}=step;
    return value.slice(0,start)+(reverse?removed:added)+value.slice(start+(reverse?added:removed).length);
  }
  const cost=step=>2*(step.removed.length+step.added.length);
  function record(event,rich){
    const next=source.value;
    if(next===text || !editing)return;
    const field=rich?"rich":event?.target===yaml?"yaml":"raw";
    const diff=delta(text,next);
    const before=rich?.before || (event && rawBefore) || {start:diff.start,end:diff.start+diff.removed.length};
    const after=rich?.after || selection(field==="yaml"?yaml:source);
    rawBefore=null;
    const composing=!!(composition || event?.isComposing || rich?.composing);
    const typing=composing || (rich?rich.typing:
      ["insertText","deleteContentBackward","deleteContentForward"].includes(event?.inputType) && before.start===before.end);
    const now=performance.now(),prev=back.at(-1);
    const merge=prev && prev.field===field && typing && prev.typing &&
      ((composition && composition===prev.composition) ||
        (now-lastTime<600 && JSON.stringify(prev.after)===JSON.stringify(before)));
    for(const step of forward)bytes-=cost(step);
    forward.length=0;
    let step={...diff,field,before,after,typing,composition};
    if(merge){
      back.pop();
      bytes-=cost(prev);
      step={...step,...delta(apply(text,prev,true),next),before:prev.before};
    }
    if(step.removed!==step.added){
      back.push(step);
      bytes+=cost(step);
    }
    while(back.length>100 || (back.length>1 && bytes>8*1024*1024))bytes-=cost(back.shift());
    text=next;
    lastTime=now;
  }
  function move(reverse){
    const from=reverse?back:forward,to=reverse?forward:back;
    if(!editing || busy || !from.length || composition || text!==source.value)return;
    const step=from.pop(),pos=reverse?step.before:step.after;
    to.push(step);
    boundary();
    rawBefore=null;
    text=source.value=apply(text,step,reverse);
    Rich.restore(step.field,pos,step.start+(reverse?step.removed:step.added).length);
    source.oninput();
  }
  for(const el of [source,yaml]){
    el.addEventListener("beforeinput",()=>{rawBefore=selection(el)});
  }
  writer.addEventListener("compositionstart",()=>{composition={}},true);
  writer.addEventListener("compositionend",()=>{composition=null},true);
  function command(e){
    if(!editing || e.isComposing || e.keyCode===229 || composition ||
       (e.target.closest("input,textarea") && e.target!==source && e.target!==yaml))return;
    let reverse;
    if(e.type==="keydown"){
      if(!(e.ctrlKey || e.metaKey) || e.altKey)return;
      const key=e.key.toLowerCase();
      if(key==="z" || e.code==="KeyZ")reverse=!e.shiftKey;
      else if(key==="y" || e.code==="KeyY")reverse=false;
      else return;
    }else if(e.inputType==="historyUndo" || e.inputType==="historyRedo"){
      reverse=e.inputType==="historyUndo";
    }else return;
    e.preventDefault();
    e.stopPropagation();
    move(reverse);
  }
  // Preview is a sibling of the editor. Handle shortcuts there as well,
  // but leave filename, search and dialog fields to their native history.
  $("preview").addEventListener("keydown",command,true);
  writer.addEventListener("keydown",command,true);
  writer.addEventListener("beforeinput",command,true);
  undo.onclick=()=>move(true);
  redo.onclick=()=>move(false);
  return {record,sync,clear,boundary};
})();
