// Produce one portable desktop file, always without OAuth configuration.
const fs=require("node:fs");
const read=name=>fs.readFileSync("public/"+name,"utf8");
const data=(name,type)=>"data:"+type+";base64,"+fs.readFileSync("public/"+name).toString("base64");
const licenses=["LICENSE","public/vendor/markdown-it.LICENSE","public/vendor/js-yaml.LICENSE","public/vendor/crepe.LICENSE.txt"]
  .map(f=>fs.readFileSync(f,"utf8")).join("\n").replaceAll("&","&amp;").replaceAll("<","&lt;");
const name=process.env.GD_NAME?.trim()||"GD Wiki";
const html=read("index.html")
  .replace("<head>",`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob:; base-uri 'none'; form-action 'none'">`)
  .replace("</body>",()=>"<pre hidden id=licenses>"+licenses+"</pre></body>")
  .replaceAll("logo.svg",data("logo.svg","image/svg+xml"))
  .replace(/<link rel="stylesheet" href="([^"]+)"\s*\/?>/g,(_,name)=>"<style>"+(name==="rich.css"?read("vendor/crepe.css"):"")+read(name)+"</style>")
  .replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>{
    let code=file==="config.js" ? 'window.wikiConfig={name:'+JSON.stringify(name)+',clientId:"",serverSession:false,domain:"",readOnly:false};' : read(file);
    if(file==="rich.js")code=code.replace('import("./vendor/crepe.js"),css()',()=> 'import("'+data("vendor/crepe.js","text/javascript")+'"),Promise.resolve()');
    return "<script>"+code.replace(/<\/script/gi,"<\\/script")+"</script>";
  });
fs.mkdirSync("dist",{recursive:true});
fs.writeFileSync("dist/GD Wiki.html",html);
