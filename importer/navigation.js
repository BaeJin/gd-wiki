/* Build local Markdown links using the Notion ID recorded by the importer. */
function archiveNavigation(contents) {
  const pages = new Map();
  const byId = new Map();
  const changes = new Map();
  const unresolved = [];
  let repaired = 0;
  const uuid = /^[0-9a-f]{32}$/i;
  const notionUrl = /https?:\/\/(?:(?:www\.|app\.)?notion\.(?:so|com)|[\w-]+\.notion\.site)\//i;

  for (const [path, content] of contents) {
    if (!path.endsWith('.md') || typeof content !== 'string') continue;
    const front = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    const id = front?.[1].match(/^notion-id:\s*["']?([\da-f-]+)["']?\s*$/im)?.[1].replaceAll('-', '').toLowerCase();
    if (!id || !uuid.test(id)) continue;
    pages.set(path, {content, bodyStart: front[0].length});
    byId.set(id, byId.has(id) ? null : path);
  }

  function relative(from, to) {
    const source = from.split('/').slice(0, -1);
    const target = to.split('/');
    while (source.length && source[0] === target[0]) { source.shift(); target.shift(); }
    return '../'.repeat(source.length) + target.map(part =>
      encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
  }
  const label = path => path.split('/').pop().slice(0, -3).replace(/[\\[\]|]/g, '\\$&');
  function resolve(raw, path) {
    if (!notionUrl.test(raw)) return;
    let url;
    try { url = new URL(raw); } catch { return; }
    if (!/^(?:(?:www\.|app\.)?notion\.(?:so|com)|[\w-]+\.notion\.site)$/i.test(url.hostname)) return;
    const id = url.pathname.replace(/\/$/, '').split('/').pop()
      .match(/(?:^|-)([\da-f]{8}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{12})$/i)?.[1].replaceAll('-', '').toLowerCase();
    if (!id) return;
    const target = byId.get(id);
    let reason, anchor = '';
    if (!target) reason = byId.has(id) ? '페이지 ID 중복' : '아카이브에 대상 없음';
    else if ([...url.searchParams.keys()].some(key => !['pvs','source','source_copy'].includes(key))) reason = '보기 또는 쿼리 보존';
    else if (url.hash) {
      const block = url.hash.slice(1).replaceAll('-', '').toLowerCase();
      const note = pages.get(target);
      let matches = 0;
      function countMarkers(node) {
        if (node.type === 'paragraph' && node.children.at(-1)?.type === 'text' &&
            node.children.at(-1).value.trimEnd().endsWith(' ^'+block)) matches++;
        node.children?.forEach(countMarkers);
      }
      if (uuid.test(block)) countMarkers(ObsidianImporter.fromMarkdown(note.content.slice(note.bodyStart)));
      if (matches === 1) anchor = '#^'+block;
      else reason = '문단 위치 미확인';
    }
    if (reason) { unresolved.push({path, url: raw, reason}); return; }
    repaired++;
    return {dest: relative(path, target) + anchor, title: label(target)};
  }

  for (const [path, {content, bodyStart}] of pages) {
    const body = content.slice(bodyStart);
    if (!notionUrl.test(body)) continue;
    const edits = [];
    function visit(node) {
      const a = node.position.start.offset, b = node.position.end.offset;
      const src = body.slice(a,b);
      if (node.type === 'link' || node.type === 'definition') {
        const dest = node.url;
        if (!notionUrl.test(dest)) return;
        const index = node.type === 'definition' ? src.indexOf(dest, src.indexOf(']:')+2) :
          src.startsWith('<') ? 1 : src.indexOf(dest, src.lastIndexOf('](')+2);
        if (index < 0) return;
        const result = resolve(dest, path);
        if (result) {
          if (src === '<'+dest+'>') edits.push([a,b,'['+result.title+']('+result.dest+')']);
          else edits.push([a+index,a+index+dest.length,result.dest]);
        }
        return;
      }
      if (node.type === 'text') {
        for (const match of src.matchAll(/https?:\/\/[^\s<>()[\]|"]+/gi)) {
          const raw = match[0].replace(/[.,;:!?]+$/, '');
          const result = resolve(raw,path);
          if (result) edits.push([a+match.index,a+match.index+raw.length,'['+result.title+']('+result.dest+')']);
        }
        return;
      }
      node.children?.forEach(visit);
    }
    visit(ObsidianImporter.fromMarkdown(body));
    if (edits.length) {
      let output = body;
      for (const [a,b,text] of edits.reverse()) output = output.slice(0,a)+text+output.slice(b);
      changes.set(path,content.slice(0,bodyStart)+output);
    }
  }

  return {changes, repaired, unresolved};
}
