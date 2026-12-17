const fs = require("node:fs"), path = require("node:path");
const out = process.argv[2] || path.resolve(__dirname,"../public/vendor");
// Crepe 7.25.0 has no public hooks for slash menu scrolling or aliases.
// Limit this adaptation to its block menu and fail loudly on upstream changes.
const slashMenu = {
  name:"wiki-slash-menu",
  setup(build){
    build.onLoad({filter:/[\\/]@milkdown[\\/]crepe[\\/]lib[\\/]esm[\\/]feature[\\/]block-edit[\\/]index\.js$/},({path})=>{
      let contents=fs.readFileSync(path,"utf8");
      function replace(before,after){
        if(contents.split(before).length!==2)throw Error("Check Crepe slash menu integration: "+before);
        contents=contents.replace(before,after);
      }
      replace("scrollRoot.scrollTop = target.offsetTop - scrollRoot.offsetTop;",`
        const box=scrollRoot.getBoundingClientRect(), row=target.getBoundingClientRect();
        const top=box.top+scrollRoot.clientTop, bottom=top+scrollRoot.clientHeight;
        if(index===0)scrollRoot.scrollTop=0;
        else if(row.bottom>bottom)scrollRoot.scrollTop+=Math.ceil(row.bottom-bottom);
        else if(row.top<top)scrollRoot.scrollTop-=Math.ceil(top-row.top);
      `);
      replace("else if (hoverIndex.value >= size) hoverIndex.value = 0;",`
        else if (show.value) {
          hoverIndex.value=0;
          const list=host.value?.querySelector(".menu-groups");
          if(list)list.scrollTop=0;
        }
      `);
      replace("item.label.toLowerCase().includes(filter.toLowerCase())",
        "[item.label,...(item.keywords || [])].some(label=>label.toLowerCase().includes(filter.toLowerCase()))");
      return {contents};
    });
  }
};
async function bundle(){
const {metafile} = await require("esbuild").build({
  plugins:[slashMenu],
  entryPoints:["crepe.js"],outdir:out,bundle:true,format:"esm",minify:true,
  target:"es2022",metafile:true,legalComments:"inline",
  define:{"process.env.NODE_ENV":'"production"'}
});
const roots = new Set();
for (const output of Object.values(metafile.outputs)) {
  for (const input of Object.keys(output.inputs)) {
    if(!input.includes('node_modules/'))continue;
    let dir = path.dirname(input);
    while (dir.includes("node_modules")) {
      const packageFile=path.join(dir,"package.json");
      if(fs.existsSync(packageFile) && JSON.parse(fs.readFileSync(packageFile)).name) {
        roots.add(dir);break;
      }
      dir=path.dirname(dir);
    }
  }
}
const notices=[];
for (const root of [...roots].sort()) {
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')));
  const names=fs.readdirSync(root).filter(n=>/^(licen[sc]e|copying|notice)(\.|$)/i.test(n));
  if(!names.length) console.warn("No license file:",pkg.name,pkg.license);
  notices.push([pkg.name+" "+pkg.version+" ("+pkg.license+")",...names.map(n=>fs.readFileSync(path.join(root,n),"utf8"))].join("\n"));
}
fs.writeFileSync(path.join(out,"crepe.LICENSE.txt"),notices.join("\n\n--------\n\n"));

}
bundle().catch(error=>{console.error(error);process.exitCode=1});
