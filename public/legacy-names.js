// Read-only compatibility for imported names. Never use this to select a Drive write target.
const LegacyNames = (()=>{
  const tidy=s=>s.normalize("NFC").toLowerCase();
  const compact=s=>s.replace(/[ \u00a0]+/g," ").trim();
  function lookup(entries) {
    // Build the suffix table only when exact names and paths cannot resolve a link.
    let names;
    return relative=>{
      if (!names) {
        names=new Map();
        for(const e of entries) {
          if(!/\.md$/i.test(e.path)) continue;
          const parts=e.path.slice(0,-3).split("/");
          for(let i=0;i<parts.length;i++) {
            const key=tidy(compact(parts.slice(i).join("/")));
            names.set(key,names.has(key)?null:e);
          }
        }
      }
      return names.get(tidy(compact(relative.replace(/\.md$/i,""))));
    };
  }
  function pairPages(parent) {
    const groups = new Map();
    for (const node of parent.children.values()) {
      if (node.children.size) pairPages(node);
      const name = tidy(node.name).replace(/[\[\]]/g, "")
        .replace(/(\S)-(?=\s)/g, "$1")
        .replace(/\s+/g, " ").trim();
      if (!name) continue;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(node);
    }
    for (const pair of groups.values()) {
      if (pair.length !== 2) continue;
      const folder = pair.find((n) => n.children.size && !n.page);
      const page = pair.find((n) => !n.children.size && n.page);
      if (folder && page) {
        folder.page = page.page;
        parent.children.delete(page.key);
      }
    }
  }
  return {pairPages,compact,lookup};
})();
if (typeof module!=="undefined") module.exports=LegacyNames;
