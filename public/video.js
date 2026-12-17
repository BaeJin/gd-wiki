// Use only known player origins. Never put the wiki URL or OAuth token in the embed.
const VideoPreview = (() => {
  function youtube(href) {
    if (!/^https?:\/\//i.test(href)) return;
    let url;
    try { url=new URL(href); } catch { return; }
    if (url.username || url.password || url.port) return;
    const host=url.hostname.replace(/^www\./,"");
    let id;
    if (host==="youtu.be") id=url.pathname.match(/^\/([\w-]+)\/?$/)?.[1];
    else if (["youtube.com","m.youtube.com","music.youtube.com","youtube-nocookie.com"].includes(host)) {
      id=url.pathname==="/watch" ? url.searchParams.get("v") :
        url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)\/?$/)?.[1];
    }
    if (!/^[\w-]{11}$/.test(id || "")) return;
    const player=new URL("https://www.youtube-nocookie.com/embed/"+id);
    const time=url.searchParams.get("t") || url.searchParams.get("start") || url.hash.slice(1).replace(/^t=/,"");
    const parts=time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (parts) {
      const seconds=Number(parts[1]||0)*3600+Number(parts[2]||0)*60+Number(parts[3]||0);
      if (seconds>0 && Number.isSafeInteger(seconds)) player.searchParams.set("start",seconds);
    }
    return player;
  }
  function drive(file,href) {
    if (!file?.linkOnly || file.capabilities?.canDownload!==true || !/^[\w-]+$/.test(file.id)) return;
    const type=file.mimeType || "";
    if (!type.startsWith("video/") && !((!type || type==="application/octet-stream") &&
        /\.(mp4|webm|mov|m4v|avi|mkv|mpeg|mpg|wmv|3gp)$/i.test(file.name))) return;
    const player=new URL("https://drive.google.com/file/d/"+file.id+"/preview");
    const key=new URL(href).searchParams.get("resourcekey");
    if (key && /^[\w-]+$/.test(key)) player.searchParams.set("resourcekey",key);
    return player;
  }
  function close() {
    const active=document.querySelector('#preview .video-toggle[aria-expanded="true"]');
    if (active) {
      active.nextElementSibling.remove();
      active.textContent="▶ 미리보기";
      active.setAttribute("aria-expanded","false");
    }
  }
  function attach(link,file) {
    const player=file ? drive(file,link.href) : youtube(link.href);
    if (!player) return;
    const button=document.createElement("button");
    button.className="video-toggle";
    button.type="button";
    button.textContent="▶ 미리보기";
    button.setAttribute("aria-expanded","false");
    link.after(button);
    button.onclick=()=>{
      const opened=button.getAttribute("aria-expanded")==="true";
      close();
      if (opened) return;
      const panel=document.createElement("span");
      panel.className="video-panel";
      const frame=document.createElement("iframe");
      frame.title=(link.textContent.trim() || file?.name || "영상")+" 미리보기";
      frame.allowFullscreen=true;
      frame.allow="encrypted-media; picture-in-picture";
      frame.referrerPolicy="origin";
      frame.src=player.href;
      const original=document.createElement("a");
      original.href=link.href;
      original.target="_blank";
      original.rel="noopener noreferrer";
      original.textContent=(file?"Google Drive":"YouTube")+"에서 원본 열기 ↗";
      panel.append(frame,original);
      button.after(panel);
      button.textContent="미리보기 닫기";
      button.setAttribute("aria-expanded","true");
    };
  }
  return {attach,close};
})();
