import {CrepeBuilder} from "@milkdown/crepe/builder";
import {blockEdit} from "@milkdown/crepe/feature/block-edit";
import {listItem} from "@milkdown/crepe/feature/list-item";
import {placeholder} from "@milkdown/crepe/feature/placeholder";
import {table} from "@milkdown/crepe/feature/table";
import {toolbar} from "@milkdown/crepe/feature/toolbar";
import {linkTooltip} from "@milkdown/crepe/feature/link-tooltip";
import {cursor} from "@milkdown/crepe/feature/cursor";
import {markdownSourceKey,sourceParserCtx,editorViewCtx,editorViewOptionsCtx,nodeViewCtx,commandsCtx} from "@milkdown/kit/core";
import {clearTextInCurrentBlockCommand} from "@milkdown/kit/preset/commonmark";
import {listenerConfigCtx} from "@milkdown/kit/plugin/listener";
import {uploadConfig} from "@milkdown/kit/plugin/upload";
import {Selection,TextSelection} from "@milkdown/kit/prose/state";
import {Decoration,DecorationSet} from "@milkdown/kit/prose/view";
import "@milkdown/crepe/theme/classic.css";
import "@milkdown/crepe/theme/common/prosemirror.css";
import "@milkdown/crepe/theme/common/reset.css";
import "@milkdown/crepe/theme/common/block-edit.css";
import "@milkdown/crepe/theme/common/cursor.css";
import "@milkdown/crepe/theme/common/list-item.css";
import "@milkdown/crepe/theme/common/placeholder.css";
import "@milkdown/crepe/theme/common/table.css";
import "@milkdown/crepe/theme/common/toolbar.css";
import "@milkdown/crepe/theme/common/link-tooltip.css";

const textGroup = {label:"텍스트",text:{label:"본문"},quote:{label:"인용문"},divider:{label:"구분선"},
  h1:{label:"제목 1"},h2:{label:"제목 2"},h3:{label:"제목 3"},h4:null,h5:null,h6:null};
const listGroup = {label:"목록",bulletList:{label:"글머리 목록"},orderedList:{label:"번호 목록"},taskList:{label:"체크리스트"}};
const icon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m3 17 5-4 4 3 4-5 5 6"/></svg>';

// Anchor the controls to the first line, including in wrapped blocks and lists.
function blockPosition({active:{el}}){
  const box=el.getBoundingClientRect();
  const selector="p,h1,h2,h3,h4,h5,h6";
  const line=el.matches(selector)?el:el.querySelector(selector);
  if(!line)return new DOMRect(box.left,box.top,box.width,Math.min(box.height,26));
  const style=getComputedStyle(line);
  const top=line.getBoundingClientRect().top+parseFloat(style.paddingTop);
  return new DOMRect(box.left,top,box.width,parseFloat(style.lineHeight));
}

export async function mount(root,body,hooks) {
  const editor=new CrepeBuilder({root,defaultValue:body,preserveSource:true})
    .addFeature(cursor)
    .addFeature(listItem)
    .addFeature(placeholder,{text:"내용을 입력하거나 / 로 블록 추가",mode:"block"})
    .addFeature(table)
    .addFeature(linkTooltip,{inputPlaceholder:"링크 붙여넣기"})
    .addFeature(toolbar,{boldLabel:"굵게",italicLabel:"기울임",linkLabel:"링크",codeLabel:"코드",strikethroughLabel:"취소선"})
    .addFeature(blockEdit,{textGroup,listGroup,advancedGroup:{label:"삽입",table:{label:"표"},codeBlock:{label:"코드 블록"}},
      blockHandle:{getPosition:blockPosition,getPlacement:()=>"left"},
      buildMenu(builder){
        const group=builder.getGroup("advanced");
        const run=fn=>ctx=>{
          ctx.get(commandsCtx).call(clearTextInCurrentBlockCommand.key);
          fn();
        };
        const pages=builder.addGroup("pages","문서");
        if(hooks.child)pages.addItem("child",{
          label:"새 페이지 만들기",keywords:["하위 문서 만들기","새 문서","page"],
          icon:'<span>＋</span>',onRun:run(hooks.child)
        });
        pages.addItem("wiki",{label:"위키 문서 연결",icon:'<span>[[</span>',onRun:run(()=>{insert("[[");hooks.suggest()})});
        const groups=builder.build();
        groups.unshift(groups.pop());
        if(hooks.upload)group.addItem("asset",{label:"이미지 업로드",icon,onRun:run(hooks.choose)});
      }});
  let view,ready=false;
  function insert(text,from=view.state.selection.from,to=view.state.selection.to) {
    view.dispatch(view.state.tr.insertText(text,from,to).setMeta("wikiCommand",true).scrollIntoView());
    view.focus();
  }
  function image(src,alt) {
    const dom=document.createElement("img");
    dom.alt=alt||"이미지";
    dom.referrerPolicy="no-referrer";
    dom.loading="lazy";
    hooks.image(dom,src);
    return dom;
  }
  let lastDoc,decorations;
  function wikiMarks({doc}) {
    if(lastDoc===doc)return decorations;
    lastDoc=doc;
    const marks=[];
    doc.descendants((node,pos)=>{
      if(node.type.spec.code)return false;
      if(!node.isText || node.marks.some(mark=>mark.type.spec.code))return;
      for(const m of node.text.matchAll(/(!?)\[\[([^\]\n]+)\]\]/g)){
        const from=pos+m.index,to=from+m[0].length;
        marks.push(Decoration.inline(from,to,{class:"wiki-ref"}));
        const src=m[2].split("|")[0];
        if(m[1] && /\.(png|jpe?g|gif|webp)$/i.test(src))
          marks.push(Decoration.widget(to,()=>image(src,src),{key:src,side:1}));
      }
    });
    return decorations=DecorationSet.create(doc,marks);
  }
  editor.editor.config(ctx=>{
    ctx.set(listenerConfigCtx,{debounce:0});
    // The built-in paste uploader would write a browser-only blob URL into Markdown.
    ctx.update(uploadConfig.key,prev=>({...prev,uploader:async()=>[]}));
    ctx.update(nodeViewCtx,prev=>[...prev,["image",node=>({dom:image(node.attrs.src,node.attrs.alt)})]]);
    ctx.update(editorViewOptionsCtx,prev=>({...prev,decorations:wikiMarks,
      attributes:{"aria-label":"문서 본문",spellcheck:"false"}}));
  });
  // Only retain immutable document trees for the lifetime of this view. The
  // Markdown history survives a schema change or a switch to the raw editor.
  const snapshots=new WeakMap();
  function bookmark(state){
    const selection=state.selection.toJSON();
    snapshots.set(selection,{doc:state.doc,source:markdownSourceKey.getState(state)?.current});
    return selection;
  }
  function dispatchTransaction(tr){
    const before=view.state;
    view.updateState(before.apply(tr));
    const after=view.state;
    if(!ready || !tr.docChanged || before.doc.eq(after.doc))return;
    const step=tr.steps.length===1 && tr.steps[0];
    const content=step?.slice?.content;
    const simple=content && (!content.size || (content.childCount===1 && content.firstChild.isText));
    const typing=simple && !tr.getMeta("uiEvent") && !tr.getMeta("wikiCommand") &&
      (view.composing || (before.selection.empty && Math.abs(step.to-step.from)<=2 && content.size<=2));
    hooks.change(editor.getMarkdown(),{
      before:bookmark(before),after:bookmark(after),typing,composing:view.composing
    });
  }
  try {
    await editor.create();
    view=editor.editor.ctx.get(editorViewCtx);
    view.setProps({dispatchTransaction});
    ready=true;
  }catch(err){await editor.destroy().catch(()=>{});throw err}
  return {
    insert,
    insertImage(src){
      const {schema,tr}=view.state;
      view.dispatch(tr.replaceSelectionWith(schema.nodes.image.create({src,alt:"이미지"}))
        .setMeta("wikiCommand",true).scrollIntoView());
      view.focus();
    },
    restore(body,selection){
      const {doc,source}=snapshots.get(selection) || editor.editor.ctx.get(sourceParserCtx)(body);
      const tr=view.state.tr.replaceWith(0,view.state.doc.content.size,doc.content)
        .setMeta(markdownSourceKey,{source}).setMeta("addToHistory",false);
      // A raw Markdown selection has no exact ProseMirror coordinate. Keep
      // the caret near the changed block instead of jumping to the top.
      const end=view.state.doc.content.findDiffEnd(tr.doc.content);
      const fallback=()=>Selection.near(tr.doc.resolve(Math.min(
        tr.doc.content.size,end?.b ?? view.state.selection.head)));
      try{
        tr.setSelection(selection ? Selection.fromJSON(tr.doc,selection) : fallback());
      }catch{
        tr.setSelection(fallback());
      }
      view.updateState(view.state.apply(tr.scrollIntoView()));
      view.focus();
    },
    insertLink(label,href,from=view.state.selection.from,to=view.state.selection.to){
      const {schema,tr}=view.state;
      const mark=schema.marks.link.create({href});
      tr.replaceWith(from,to,schema.text(label,[mark]));
      tr.setSelection(TextSelection.create(tr.doc,from+label.length));
      view.dispatch(tr.removeStoredMark(schema.marks.link).scrollIntoView());
      view.focus();
    },
    focus:()=>view.focus(),
    lock:busy=>{if(editor.readonly!==busy) editor.setReadonly(busy)},
    destroy:()=>{ready=false;return editor.destroy()},
    move(x,y){
      const hit=view.posAtCoords({left:x,top:y});
      if(hit)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(hit.pos))));
    },
    query(){
      const {empty,$from}=view.state.selection;
      if(!empty || $from.parent.type.spec.code)return;
      const text=$from.parent.textBetween(0,$from.parentOffset,"","\uFFFC");
      const match=/(?:^|[^!])\[\[([^\[\]\n|]{0,100})$/.exec(text);
      if(match)return {q:match[1],from:$from.pos-match[1].length-2,to:$from.pos,rect:view.coordsAtPos($from.pos)};
    }
  };
}
