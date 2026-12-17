const markdown=require("../public/vendor/markdown-it.js");
const relations=require("../public/relations.js");
const {randomUUID}=require("node:crypto");

// Only rewrite parsed inline link destinations. Leave the label and all other bytes intact.
module.exports=function repair(from,to) {
  if (![from,to].every(id=>typeof id==="string" && /^[\w-]+$/.test(id)) || from===to)
    throw Error("Specify two different Drive file IDs.");
  const md=markdown({html:false,linkify:true});
  const parser=relations(md,require("../public/vendor/js-yaml.min.js"));
  return (source,body)=>{
    const empty={body,targets:new Set(),edits:[],stats:{}};
    if (!source.refs.includes(parser.driveUrl(from))) return empty;
    const prefix=body.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] || "";
    const content=body.slice(prefix.length);
    const marker="GD"+randomUUID().replaceAll("-","");
    const raw=[];
    const probe=content.replace(/\]\((https:\/\/drive\.google\.com\/(?:open\?id=[\w-]+|file\/d\/[\w-]+(?:\/view)?))(?=\))/gi,
      (whole,url,start)=>{
        if (parser.driveId(url)!==from) return whole;
        const replacement=parser.driveUrl(marker+raw.length);
        raw.push({start:start+2,length:url.length,replacement});
        return "]("+replacement;
      });
    const links=new Set();
    for (const block of md.parse(probe,{})) for (const t of block.children||[])
      if (t.type==="link_open") links.add(t.attrGet("href"));
    const edits=raw.filter(e=>links.has(e.replacement));
    if (!edits.length) return {...empty,stats:{unsupported:1}};
    let result="",at=0;
    for (const e of edits) {
      result+=content.slice(at,e.start)+parser.driveUrl(to);
      at=e.start+e.length;
    }
    result+=content.slice(at);
    return {body:prefix+result,targets:new Set([to]),edits,stats:{}};
  };
};
