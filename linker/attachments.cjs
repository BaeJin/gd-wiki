// Explicit migration only. A path, the scanner's binding and the parsed
// reference must identify the same non-Markdown file. Never guess by title.
const path=require("node:path").posix;
const mdFactory=require("../public/vendor/markdown-it.js");
const relations=require("../public/relations.js");
const key=p=>p.normalize("NFC").toLowerCase();
const escape=s=>s.replace(/[\\*_\[\]<>`&~!|]/g,"\\$&");
module.exports=function planner(entries){
  const md=mdFactory({html:false,linkify:true});
  // markdown-it omits escaped punctuation (text_special) from default image alt text.
  const imageRenderer=md.renderer.rules.image;
  md.renderer.rules.image=(tokens,i,...args)=>{
    for(const child of tokens[i].children||[]) if(child.type==="text_special")child.type="text";
    return imageRenderer(tokens,i,...args);
  };
  const parser=relations(md,require("../public/vendor/js-yaml.min.js"));
  parser.index(entries);
  const paths=new Map();
  for(const e of entries){
    const k=key(e.path);
    paths.set(k,paths.has(k)?null:e);
  }
  return (doc,body)=>{
    const pins=new Map(doc.bindings),targets=new Set(),edits=[],stats={};
    const skip=k=>stats[k]=(stats[k]||0)+1;
    const prefix=body.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0]||"";
    const content=body.slice(prefix.length);
    const marker="asset"+require("node:crypto").randomUUID().replaceAll("-","");
    const raw=new Map();
    // Mark only simple inline destinations. The parser excludes code, escaped
    // literals and other constructs that merely look like a Markdown link.
    const probe=content.replace(/!?\[\[([^\]\r\n]+)\]\]|!?\[[^\[\]\r\n]*\]\((<[^<>\r\n]+>|(?:\\[()]|[^\s()<>\\])+)(?=[\s)])/g,
      (text,inside,href,start)=>{
        const id=marker+raw.size+"x";
        if(inside){
          raw.set(id,{start,text,inside});
          return text.replace("[[","[["+id);
        }
        const angled=href.startsWith("<");
        const dest=angled?href.slice(1,-1):href;
        const offset=text.length-href.length+(angled?1:0);
        raw.set(id,{start:start+offset,text:dest});
        return text.slice(0,offset)+id+text.slice(offset);
      });
    const planned=new Map();
    for(const block of md.parse(probe,{}))for(const token of block.children||[]){
      const attr=token.type==="image"?"src":token.type==="link_open"?"href":null;
      const marked=attr?token.attrGet(attr):token.meta?.target;
      if(!marked?.startsWith(marker))continue;
      const id=marked.slice(0,marked.indexOf("x",marker.length)+1);
      const r=raw.get(id);
      if(!r)continue;
      const ref=marked.slice(id.length);
      if(!ref || /^([a-z][\w+.-]*:|\/\/)|[#?\\]/i.test(ref))continue;
      let decoded;
      try{decoded=decodeURIComponent(ref)}catch{decoded=ref}
      if(/\.md$/i.test(decoded))continue;
      const relative=path.normalize(path.join(path.dirname(doc.path),decoded));
      const file=paths.get(key(decoded.startsWith("/")?decoded.slice(1):relative));
      if(!file || /\.md$/i.test(file.path) || file.id!==pins.get(ref) ||
          parser.resolvePath(ref,doc)?.id!==file.id){skip("unverified");continue}
      const url=parser.driveUrl(file.id);
      let text=url;
      if(r.inside){
        const parts=r.inside.replace(/\\\|/g,"|").split("|");
        if(parts.length>2 || parts[1]==="" || parts[0]!==ref ||
           !!token.meta.embed!==r.text.startsWith("!")){skip("special");continue}
        const image=token.meta.embed && /\.(png|jpe?g|gif|webp)$/i.test(file.path);
        text=(image?"!":"")+"["+escape(parts[1]||ref)+"]("+url+")";
      }
      planned.set(ref,url);
      edits.push({start:prefix.length+r.start,length:r.text.length,text});
      targets.add(file.id);
    }
    if(!edits.length)return {body,stats,targets,edits};
    let result=body;
    for(const e of edits.sort((a,b)=>b.start-a.start))
      result=result.slice(0,e.start)+e.text+result.slice(e.start+e.length);
    // Render both forms with only the intended URL substitutions normalized.
    const esc=md.utils.escapeHtml;
    md.renderer.rules.wikilink=(tokens,i)=>{
      const {target,label,embed}=tokens[i].meta;
      if(!planned.has(target))return "<wiki>"+esc(JSON.stringify(tokens[i].meta))+"</wiki>";
      const url=esc(planned.get(target));
      return embed && /\.(png|jpe?g|gif|webp)$/i.test(target)
        ? '<img src="'+url+'" alt="'+esc(label)+'">'
        : '<a href="'+url+'">'+esc(label)+'</a>';
    };
    const tokens=md.parse(content,{});
    for(const b of tokens)for(const t of b.children||[]){
      const attr=t.type==="image"?"src":t.type==="link_open"?"href":null;
      if(attr && planned.has(t.attrGet(attr)))t.attrSet(attr,planned.get(t.attrGet(attr)));
    }
    if(md.renderer.render(tokens,md.options,{})!==md.render(result.slice(prefix.length))){
      stats.renderMismatch=edits.length;
      return {body,stats,targets:new Set(),edits:[]};
    }
    return {body:result,stats,targets,edits};
  };
};
