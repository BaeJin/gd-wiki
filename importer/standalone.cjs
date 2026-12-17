// Package the reviewed engine and notices for offline use.
const fs=require("node:fs"), path=require("node:path");
const read=file=>fs.readFileSync(path.join(__dirname,file),"utf8");
const notices=["../LICENSE","LICENSE-importer","THIRD_PARTY_LICENSES.txt"].map(read);
const engine=read("engine.js");
for(const notice of notices.slice(1))if(!engine.includes(notice.trim()))throw Error("Refresh bundle notices before distributing");
const html=read("Notion 가져오기.html")
  .replace(/<details>.*?<\/details>/,()=>"<details><summary>라이선스 및 출처</summary><pre>"+
    notices.join("\n\n").replaceAll("&","&amp;").replaceAll("<","&lt;")+"</pre></details>")
  .replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>"<script>"+
    read(file).replace(/<\/script/gi,"<\\/script")+"</script>");
const out=path.join(__dirname,"../dist");
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,"GD-Wiki-Importer.html"),html);
