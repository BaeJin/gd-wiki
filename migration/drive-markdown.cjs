// Plan legacy wikilink replacements without writing to Drive. Both the
// recorded binding and an independent, unique path match must agree.
const markdown = require("../public/vendor/markdown-it.js");
const relations = require("../public/relations.js");
const path = require("node:path").posix;

module.exports = function planner(documents) {
  const md = markdown({html:false,linkify:true});
  const parser = relations(md,require("../public/vendor/js-yaml.min.js"));
  parser.index(documents);
  const ids = new Set(documents.map(d=>d.id));
  const key = s=>relations.compact(s).normalize("NFC").toLowerCase();
  const names = new Map();
  for(const doc of documents) {
    const parts=doc.path.slice(0,-3).split("/");
    for(let i=0;i<parts.length;i++) {
      const k=key(parts.slice(i).join("/"));
      names.set(k,names.has(k)?null:doc.id);
    }
  }
  const esc=md.utils.escapeHtml;
  const escapeLabel=s=>s.replace(/[\\*_\[\]<>`&~!|]/g,"\\$&");
  function identify(ref,source,pins) {
    if(!ref || /[#?\\]|^[a-z]+:/i.test(ref))return "special";
    const pin=pins.get(ref);
    if(!pin || pin==="!unavailable")return "unresolved";
    if(!ids.has(pin))return "attachment";
    let decoded;
    try { decoded=decodeURIComponent(ref); }
    catch { decoded=ref; }
    decoded=decoded.replace(/\.md$/i,"");
    const expected=decoded.startsWith(".") ? path.join(path.dirname(source.path),decoded) : decoded.replace(/^\/+/,"");
    if(names.get(key(expected))!==pin || parser.resolvePath(ref,source)?.id!==pin)
      return "ambiguous";
    return {id:pin,url:parser.driveUrl(pin)};
  }
  return function plan(source,body) {
    const pins=new Map(source.bindings);
    const prefix=body.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] || "";
    const content=body.slice(prefix.length);
    const stats={}, edits=[], targets=new Set();
    const count=k=>stats[k]=(stats[k]||0)+1;
    // Match raw positions to parsed wikilinks, excluding code, escapes and embeds.
    const marker="gdmark"+require("node:crypto").randomUUID().replaceAll("-","");
    const raw=[];
    const probe=content.replace(/!?\[\[([^\]\r\n]+)\]\]/g,(s,inside,start)=>{
      if(s.startsWith("!"))return s;
      raw.push({s,inside,start});
      return "[["+marker+raw.length+inside+"]]";
    });
    if(!raw.length)return {body,stats,targets,edits};
    const parsed=new Map();
    for(const block of md.parse(probe,{})) for(const t of block.children||[]) {
      if(t.type==="wikilink" && t.meta.target.startsWith(marker))
        parsed.set(t.meta.target,t.meta);
    }
    const links=new Map();
    for(const [i,{s,inside,start}] of raw.entries()) {
      const [ref,alias,...extra]=inside.replace(/\\\|/g,"|").split("|");
      const match=parsed.get(marker+(i+1)+ref);
      if(!match){count("literal");continue;}
      if(extra.length || alias==="" || (alias && match.label!==alias)){count("special");continue;}
      const dest=identify(ref,source,pins);
      if(typeof dest==="string"){count(dest);continue;}
      const label=alias||ref;
      const text="["+escapeLabel(label)+"]("+dest.url+")";
      links.set(ref,dest.url);
      edits.push({start:prefix.length+start,length:s.length,text});
      targets.add(dest.id);
    }
    if(!edits.length)return {body,stats,targets,edits};
    let result="",at=0;
    for(const edit of edits) {
      result+=body.slice(at,edit.start)+edit.text;
      at=edit.start+edit.length;
    }
    result+=body.slice(at);
    // Compare rendered structure, text and destination of every changed anchor.
    md.renderer.rules.wikilink=(tokens,i)=>{
      const {target,label,embed}=tokens[i].meta;
      if(!embed && links.has(target))return '<a href="'+esc(links.get(target))+'">'+esc(label)+'</a>';
      return "<wiki>"+esc(JSON.stringify(tokens[i].meta))+"</wiki>";
    };
    if(md.render(content)!==md.render(result.slice(prefix.length))) {
      stats.renderMismatch=edits.length;
      return {body,stats,targets:new Set(),edits:[]};
    }
    return {body:result,stats,targets,edits};
  };
};
