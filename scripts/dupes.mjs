// Shared "is this the same story?" test, used by update-news.mjs (before adding a story)
// and check-duplicates.mjs (after the briefing is written).
//
// Two headlines about one event rarely share many words ("UVA to offer free ChatGPT access…"
// vs "UVA opens ChatGPT Edu… on Jan. 5"), so words are weighted by how rare they are in the
// feed: sharing "UVA" counts for far more than sharing "students" or "AI".

const STOP = new Set(("a an and are as at be by for from has have in into is it its new of on or over says " +
  "that the their this to up was will with after amid about how why what more now than via across out not " +
  "can could may get gets give gives offer offers offering open opens launch launches launched announce announces " +
  "announced plan plans use uses using all its your our just").split(" "));

const stem = w => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
export const norm = s => String(s || "").toLowerCase().replace(/['’]s\b/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export const tokens = s => new Set(norm(s).split(" ").filter(w => w.length > 1 && !STOP.has(w)).map(stem));

// Every headline a story has gone by: the edited title, the original feed title,
// and any copies merged into it earlier (alsoSeen).
export const titlesOf = i => [i.title, i.sourceTitle, ...((i.alsoSeen || []).map(a => a.title))].filter(Boolean);
export const urlsOf = i => [i.url, ...((i.alsoSeen || []).map(a => a.url))].filter(Boolean);
const tokensOf = i => { const t = new Set(); for (const s of titlesOf(i)) for (const w of tokens(s)) t.add(w); return t; };

const canon = u => {
  try { const x = new URL(u); if (x.hostname === "news.google.com") return u; return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); }
  catch { return u; }
};

// Word weights from a list of stories (the feed). Rare words weigh more.
export function weights(items) {
  const df = new Map();
  for (const i of items) for (const w of tokensOf(i)) df.set(w, (df.get(w) || 0) + 1);
  const n = items.length;
  return w => Math.log((n + 2) / ((df.get(w) || 0) + 1));
}

// Score 0..1: weighted share of the shorter headline's words that the other one also has.
export function score(a, b, wt) {
  const A = tokensOf(a), B = tokensOf(b);
  if (!A.size || !B.size) return 0;
  let shared = 0, sa = 0, sb = 0;
  for (const w of A) { sa += wt(w); if (B.has(w)) shared += wt(w); }
  for (const w of B) sb += wt(w);
  return shared / Math.min(sa, sb);
}

export const LIKELY = 0.6;   // treated as the same story
export const POSSIBLE = 0.42; // shown for a person to decide
const WINDOW_DAYS = 10;

const days = (a, b) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 864e5;

// How alike two stories are: { level: "likely" | "possible" | null, score, why }
export function compare(a, b, wt) {
  const ua = new Set(urlsOf(a).map(canon));
  if (urlsOf(b).some(u => ua.has(canon(u)))) return { level: "likely", score: 1, why: "same link" };
  if (a.date && b.date && days(a, b) > WINDOW_DAYS) return { level: null, score: 0 };
  const s = score(a, b, wt);
  return { level: s >= LIKELY ? "likely" : s >= POSSIBLE ? "possible" : null, score: s, why: "similar headlines" };
}

// All pairs in a list that look like the same story, most alike first.
export function findDuplicates(items, wt = weights(items)) {
  const out = [];
  for (let x = 0; x < items.length; x++) for (let y = x + 1; y < items.length; y++) {
    const a = items[x], b = items[y];
    if ((a.distinctFrom || []).includes(b.id) || (b.distinctFrom || []).includes(a.id)) continue; // a person said: different stories
    const r = compare(a, b, wt);
    if (r.level) out.push({ a, b, ...r });
  }
  return out.sort((p, q) => q.score - p.score);
}

// Which copy to keep: a written-up (curated) story beats an automatic one, a direct
// publisher link beats a Google News link, then the fuller write-up, then the earlier one.
const rank = i => [i.curated ? 1 : 0, /news\.google\.com/.test(i.url || "") ? 0 : 1,
  (i.summary || "").length + (i.whyItMatters || "").length, -Date.parse(i.date || 0)];
export function keeperOf(a, b) {
  const ra = rank(a), rb = rank(b);
  for (let k = 0; k < ra.length; k++) if (ra[k] !== rb[k]) return ra[k] > rb[k] ? a : b;
  return a;
}

// Fold `drop` into `keep`: remember its headline and link so the next headline pull
// recognizes it and doesn't add it again, and keep anything useful it had.
export function merge(keep, drop) {
  const seen = keep.alsoSeen || (keep.alsoSeen = []);
  for (const c of [{ title: drop.sourceTitle || drop.title, url: drop.url, source: drop.source }, ...(drop.alsoSeen || [])])
    if (!seen.some(s => s.url === c.url)) seen.push(c);
  // Remember the dropped story's id, so links to it (shares, embeds) can lead to the kept one.
  const ids = keep.mergedIds || (keep.mergedIds = []);
  for (const x of [drop.id, ...(drop.mergedIds || [])]) if (x && x !== keep.id && !ids.includes(x)) ids.push(x);
  if (drop.freeEdu && !keep.freeEdu) keep.freeEdu = true;
  if (drop.forInstructors && !keep.forInstructors) keep.forInstructors = true;
  for (const t of drop.tools || []) if (!(keep.tools || (keep.tools = [])).includes(t)) keep.tools.push(t);
  return keep;
}
