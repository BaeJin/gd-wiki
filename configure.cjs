const fs=require("node:fs");
function config(cloud=false){
  const env=process.env;
  const clientId=env.GD_CLIENT_ID?.trim() || "";
  const origin=env.GD_ORIGIN?.trim();
  if(cloud && (!clientId || !env.GD_GOOGLE_SECRET?.trim() || !/^[0-9a-f]{64}$/i.test(env.GD_SESSION_KEY?.trim()||"") ||
    !origin?.startsWith("https://") || new URL(origin).origin!==origin))
    throw Error("Check GD_ORIGIN, GD_CLIENT_ID, GD_GOOGLE_SECRET and GD_SESSION_KEY.");
  const data={name:env.GD_NAME?.trim()||"GD Wiki",clientId,domain:env.GD_DOMAIN?.trim()||"",serverSession:cloud,readOnly:false};
  return "window.wikiConfig="+JSON.stringify(data)+";\n";
}
module.exports=config;
if(require.main===module)fs.writeFileSync("public/config.js",config(true));
