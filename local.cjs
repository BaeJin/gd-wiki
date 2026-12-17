const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const envPath=path.join(__dirname,".env");
if(fs.existsSync(envPath)) process.loadEnvFile(envPath);
const config=require("./configure.cjs")();
const types={js:"text/javascript",css:"text/css",html:"text/html",svg:"image/svg+xml"};
const base=path.join(__dirname,"public");
const files=new Map();
for(const sub of ["","vendor/"])for(const name of fs.readdirSync(path.join(base,sub))){
  const type=types[name.split(".").pop()];
  if(type)files.set("/"+sub+name,{type,body:name==="config.js"?config:fs.readFileSync(path.join(base,sub,name))});
}
http.createServer((req,res)=>{
  const route=req.url.split("?")[0];
  const f=files.get(route==="/"?"/index.html":route);
  if(req.headers.host!=="localhost:8790" || !f || req.method!=="GET")return res.writeHead(404).end();
  res.writeHead(200,{"Content-Type":f.type+"; charset=utf-8","Cache-Control":"no-store","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
  res.end(f.body);
}).listen(8790,"127.0.0.1",()=>console.log("GD Wiki   http://localhost:8790   Ctrl+C to stop"));
