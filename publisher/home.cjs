"use strict";

// Only indexed Markdown documents participate. Paths determine candidate depth,
// while stable Drive IDs determine reachability, even after a rename or move.
function selectHome(documents, wiki = {}) {
  if (!wiki || typeof wiki !== "object" || Array.isArray(wiki) ||
      (wiki.home != null && (typeof wiki.home !== "string" || !wiki.home.trim())))
    throw Error("config.json의 wiki.home을 확인하세요.");

  const byId = new Map(documents.map(doc => [doc.id, doc]));
  if (wiki.home) {
    const path = wiki.home.replace(/^\/+/, "").normalize("NFC");
    const matches = documents.filter(doc => doc.path.normalize("NFC") === path);
    const doc = byId.get(wiki.home) || (matches.length === 1 && matches[0]);
    return doc ? {status:"configured", path:doc.path} : {status:"missing"};
  }
  if (!documents.length) return {status:"empty"};

  const edges = new Map();
  let depth = Infinity, candidates = [];
  for (const doc of documents) {
    const level = doc.path.split("/").length;
    if (level < depth) {
      depth = level;
      candidates = [];
    }
    if (level === depth) candidates.push(doc);
    const links = new Set();
    for (const [,target] of doc.bindings) {
      if (target !== doc.id && byId.has(target)) links.add(target);
    }
    edges.set(doc.id, links);
  }

  // Iterative traversal also handles cycles and long chains of nested pages.
  function reach(id) {
    const seen = new Set([id]);
    for (const current of seen)
      for (const next of edges.get(current)) seen.add(next);
    return seen.size;
  }
  const total = documents.length;
  let full = 0, near = 0, best = 0, leader;
  for (const doc of candidates) {
    const reached = reach(doc.id);
    if (reached > best) {
      best = reached;
      leader = doc;
    }
    if (reached === total) full++;
    if (reached * 10 >= total * 9) near++;
    if (full > 1) break;
  }
  const coverage = {reachable:best, total};
  if (full === 1 || near === 1)
    return {status:"selected", id:leader.id, path:leader.path, ...coverage};
  return {status:near ? "ambiguous" : "insufficient", ...coverage};
}

module.exports = selectHome;
