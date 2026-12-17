// Apply custom branding to static text and accessible labels without parsing HTML.
const brandName=wikiConfig.name || "GD Wiki";
const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
while(walker.nextNode()){
  const t=walker.currentNode;
  if (!t.parentElement.closest("style,script") && t.data.includes("GD Wiki"))
    t.data=t.data.replaceAll("GD Wiki",()=>brandName);
}
document.title=brandName;
for(const el of document.querySelectorAll("[title],[aria-label]")){
  for(const key of ["title","aria-label"]){
    const label=el.getAttribute(key);
    if(label?.includes("GD Wiki")) el.setAttribute(key,label.replaceAll("GD Wiki",()=>brandName));
  }
}
