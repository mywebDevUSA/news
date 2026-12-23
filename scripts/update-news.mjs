#!/usr/bin/env node
// Pulls AI-in-higher-education news from Google News and any extra RSS feeds,
// keeps college/university stories, flags tools that are free with a .edu account,
// and merges new stories into data/news.json. No dependencies: needs Node 18+.
//
//   node scripts/update-news.mjs                 fetch live feeds
//   node scripts/update-news.mjs --fixtures DIR  read saved .xml files from DIR instead (for testing)
//   node scripts/update-news.mjs --dry-run       print what would be added, write nothing

import { weights, compare, titlesOf, urlsOf } from "./dupes.mjs";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import * as C from "./config.mjs";
import { americanize } from "./style.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data", "news.json");
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const FIX = args.includes("--fixtures") ? args[args.indexOf("--fixtures") + 1] : null;

// ---------- tiny RSS reader ----------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = s => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const stripTags = s => decode(decode(s)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(xml);
  return m ? m[1] : "";
};

function parseRss(xml) {
  const out = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const it = m[0];
    let title = stripTags(tag(it, "title"));
    const source = stripTags(tag(it, "source"));
    // Google News names the publisher's site here: <source url="https://www.example.com">Example</source>
    const sourceUrl = decode((/<source\b[^>]*\burl="([^"]+)"/i.exec(it) || [])[1] || "").trim();
    // Google News titles end with " - Source"; drop it.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    let summary = stripTags(tag(it, "description"));
    if (source && summary.endsWith(source)) summary = summary.slice(0, -source.length).trim();
    if (!summary || norm(summary).startsWith(norm(title).slice(0, 40))) summary = "";
    if (summary.length > 280) summary = summary.slice(0, 277).replace(/\s+\S*$/, "") + "…";
    const link = decode(tag(it, "link")).trim();
    const pub = new Date(decode(tag(it, "pubDate")).trim());
    out.push({ title, summary, source: source || "", sourceUrl, url: link, pub: isNaN(pub) ? null : pub });
  }
  return out;
}

// ---------- helpers ----------
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const words = s => new Set(norm(s).split(" ").filter(w => w.length > 2));
function similar(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size) >= 0.7;
}
const isoDay = d => d.toISOString().slice(0, 10);
const slug = s => norm(s).split(" ").slice(0, 8).join("-");

function toolsIn(text) {
  const found = [];
  for (const t of C.TOOLS) {
    const re = new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(text) && !found.some(f => f.toLowerCase().includes(t.toLowerCase()))) found.push(t);
  }
  return found.slice(0, 4);
}

function classify(raw) {
  const text = `${raw.title} ${raw.summary}`;
  if (!C.AI.test(text)) return null;
  const higher = C.HIGHER_ED.test(text);
  const k12 = C.K12.test(text);
  if (!higher || (k12 && C.K12.test(raw.title))) return null; // college stories only
  const tools = toolsIn(text);
  const freeEdu = C.FREE.test(text);
  const forInstructors = tools.some(t => C.INSTRUCTOR_TOOLS.includes(t)) || (tools.length > 0 && C.INSTRUCTOR.test(text));
  const category = freeEdu || tools.length ? "tools"
    : C.CAREERS.test(raw.title) ? "careers"
    : C.RESEARCH.test(text) ? "research" : "policy";
  return { tools, freeEdu, forInstructors, category };
}

// ---------- fetch ----------
const gnUrl = q => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:${C.SEARCH_DAYS}d`)}&hl=en-US&gl=US&ceid=US:en`;

async function getFeeds() {
  if (FIX) {
    const files = (await readdir(FIX)).filter(f => f.endsWith(".xml")).sort();
    return Promise.all(files.map(f => readFile(join(FIX, f), "utf8")));
  }
  const urls = [...C.QUERIES.map(gnUrl), ...C.FEEDS];
  const res = await Promise.allSettled(urls.map(async u => {
    const r = await fetch(u, { headers: { "user-agent": "ai-higher-ed-news/1.0 (+RSS reader)" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${r.status} ${u}`);
    return r.text();
  }));
  res.filter(r => r.status === "rejected").forEach(r => console.warn("Feed failed:", r.reason?.message || r.reason));
  return res.filter(r => r.status === "fulfilled").map(r => r.value);
}

// ---------- main ----------
const db = JSON.parse(await readFile(DATA, "utf8"));
const existing = db.items || [];
const feeds = await getFeeds();
if (!feeds.length) { console.error("No feeds could be read; leaving news.json unchanged."); process.exit(FIX ? 1 : 0); }

const wt = weights(existing);
const now = Date.now();
const cutoff = now - (C.SEARCH_DAYS + 1) * 864e5;
const fresh = [];
for (const raw of feeds.flatMap(parseRss)) {
  if (!raw.title || !/^https:\/\//i.test(raw.url)) continue;
  // Fill in the publisher's address on stories we already have (used to match source favicons).
  if (/^https:\/\//i.test(raw.sourceUrl)) for (const x of existing) if (x.url === raw.url && !x.sourceUrl) x.sourceUrl = raw.sourceUrl;
  if (!FIX && raw.pub && raw.pub.getTime() < cutoff) continue;
  const c = classify(raw);
  if (!c) continue;
  // Catch repeats even after an editor rewrote a story's headline or swapped its link:
  // compare against the original headline (sourceTitle) and the id, which is built from it.
  // Also compare with copies merged away earlier (alsoSeen) and use the shared same-story test (dupes.mjs).
  const rawSlug = slug(raw.title);
  const probe = { title: raw.title, url: raw.url, date: isoDay(raw.pub || new Date()) };
  const dup = x => x.url === raw.url || urlsOf(x).includes(raw.url) || similar(x.title, raw.title) ||
    titlesOf(x).some(t => similar(t, raw.title)) ||
    (rawSlug.length > 20 && String(x.id || "").startsWith(rawSlug.slice(0, 40))) ||
    compare(x, probe, wt).level === "likely";
  const same = existing.find(dup);
  if (same) {
    // Remember this headline on the story we already have, so it stays recognized.
    if (!urlsOf(same).includes(raw.url)) (same.alsoSeen || (same.alsoSeen = [])).push({ title: raw.title, url: raw.url, source: raw.source || "" });
    continue;
  }
  if (fresh.some(dup)) continue;
  fresh.push({
    id: `${slug(raw.title)}-${createHash("sha1").update(raw.url).digest("hex").slice(0, 6)}`,
    title: americanize(raw.title), sourceTitle: raw.title, summary: americanize(raw.summary), whyItMatters: "", category: c.category, freeEdu: c.freeEdu,
    forInstructors: c.forInstructors, offer: "",
    tools: c.tools, date: isoDay(raw.pub || new Date()), source: raw.source || new URL(raw.url).hostname,
    url: raw.url, ...(/^https:\/\//i.test(raw.sourceUrl) ? { sourceUrl: raw.sourceUrl } : {}), addedAt: now, curated: false,
  });
}

const prio = i => (i.freeEdu ? 0 : i.category === "tools" ? 1 : 2);
const added = fresh.sort((a, b) => prio(a) - prio(b) || b.date.localeCompare(a.date)).slice(0, C.MAX_NEW_PER_RUN);

const keepFrom = isoDay(new Date(now - C.KEEP_DAYS * 864e5));
const items = [...added, ...existing]
  .filter(i => i.date >= keepFrom || (i.freeEdu && i.curated))
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, C.MAX_STORIES);

console.log(`Read ${feeds.length} feed(s). Added ${added.length} new stor${added.length === 1 ? "y" : "ies"}; ${items.length} total.`);
added.forEach(i => console.log(`  + [${i.freeEdu ? "free .edu" : i.category}] ${i.title} (${i.source})`));

if (DRY) process.exit(0);
await writeFile(DATA, JSON.stringify({ ...db, updatedAt: new Date(now).toISOString(), items }, null, 1) + "\n");
