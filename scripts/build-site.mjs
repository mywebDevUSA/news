#!/usr/bin/env node
// Builds the site's own pages from text files (no dependencies):
//   content/articles/YYYY/MM/<slug>.md  ->  articles/YYYY/MM/<slug>/index.html  (original reporting)
//   content/pages/<name>.md|.html        ->  <name>/index.html                 (About, Standards, Privacy, Terms, Submit)
//   archive/index.html and archive/YYYY/MM/index.html  (articles by month)
//   feed.xml (RSS) and data/articles.json (cards on the home page)
// Article addresses never change: they come from the publish date and the slug, both fixed at publishing.
// Runs on GitHub when content/ changes (.github/workflows/build-site.yml), or locally: node scripts/build-site.mjs
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = JSON.parse(await readFile(join(ROOT, "data", "site.json"), "utf8"));
const CATS = { free: "Free for .edu", tools: "Campus AI tools", research: "Research", policy: "Policy", careers: "Careers" };
const YEAR = new Date().getUTCFullYear();

// ---------- small helpers ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const abs = p => (/^https?:\/\//.test(p) ? p : SITE.url.replace(/\/$/, "") + "/" + String(p).replace(/^\//, ""));
const fmtDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const monthName = (y, m) => new Date(Date.UTC(+y, +m - 1, 15)).toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
const rfc822 = d => new Date(d + "T12:00:00Z").toUTCString();
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
// Link previews: some sites don't show WebP, so use a JPEG copy of the image when there is one.
const ogImage = p => { const jpg = String(p).replace(/\.webp$/i, ".jpg"); return jpg !== p && existsSync(join(ROOT, jpg.replace(/^\//, ""))) ? jpg : p; };
const safeHref = u => (/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(u) ? u : "");

// ---------- front matter (a small YAML subset) ----------
function parseValue(v) {
  v = v.trim();
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1).replace(/\\"/g, '"'); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1);
  if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(",").map(x => parseValue(x)).filter(x => x !== "");
  if (v === "true") return true;
  if (v === "false") return false;
  return v;
}
export function parseDoc(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    const sub = /^\s{2,}([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) { key = top[1]; meta[key] = top[2] === "" ? [] : parseValue(top[2]); continue; }
    if (item && key) {
      const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(item[1]);
      if (!Array.isArray(meta[key])) meta[key] = [];
      meta[key].push(kv ? { [kv[1]]: parseValue(kv[2]) } : parseValue(item[1]));
      continue;
    }
    if (sub && key && Array.isArray(meta[key]) && typeof meta[key].at(-1) === "object") meta[key].at(-1)[sub[1]] = parseValue(sub[2]);
  }
  return { meta, body: m[2] };
}

// ---------- Markdown (a safe subset: everything is escaped first) ----------
function inline(s) {
  let t = esc(s);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, txt, href) => {
    const h = safeHref(href.replace(/&amp;/g, "&"));
    return h ? `<a href="${esc(h)}">${txt}</a>` : txt;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return t;
}
export function markdown(md) {
  const out = [];
  const lines = String(md || "").replace(/\r/g, "").split("\n");
  let para = [], list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(x => `<li>${inline(x)}</li>`).join("")}</${list.tag}>`); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^(#{2,4})\s+(.*?)(?:\s+\{#([a-z0-9-]+)\})?$/.exec(line))) {
      flushPara(); flushList();
      const n = m[1].length, id = m[3] || m[2].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      out.push(`<h${n} id="${esc(id)}">${inline(m[2])}</h${n}>`); continue;
    }
    if ((m = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/.exec(line.trim()))) {
      flushPara(); flushList();
      const src = safeHref(m[2]) || (/^assets\//.test(m[2]) ? "/" + m[2] : "");
      if (src) out.push(`<figure><img src="${esc(src)}" alt="${esc(m[1])}" loading="lazy">${m[3] ? `<figcaption>${inline(m[3])}</figcaption>` : ""}</figure>`);
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flushPara(); flushList(); out.push("<hr>"); continue; }
    if ((m = /^>\s?(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
    if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== "ul") { flushList(); list = { tag: "ul", items: [] }; } list.items.push(m[1]); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushPara(); if (!list || list.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; } list.items.push(m[1]); continue; }
    flushList(); para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join("\n").replace(/<\/blockquote>\n<blockquote>/g, "\n");
}

// ---------- page template ----------
const NAV = [["/", "Latest news"], ["/archive/", "Archive"], ["/submit/", "Submit a story"], ["/about/", "About"], ["/standards/", "Standards"]];
function page({ title, description, path, body, head = "", ogType = "website", image = "", ogTitle = "", imageAlt = "" }) {
  const url = abs(path);
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ""}>${label}</a>`).join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="theme-color" content="#ffd84a">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(ogTitle || title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
${image ? `<meta property="og:image" content="${esc(abs(ogImage(image)))}">${imageAlt ? `\n<meta property="og:image:alt" content="${esc(imageAlt)}">` : ""}\n<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
${head}
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)}: original reporting" href="/feed.xml">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&family=Newsreader:opsz,wght@6..72,600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
<link rel="stylesheet" href="/pages.css">
</head>
<body class="sitepage">
<a class="skip" href="#main">Skip to content</a>
<header class="sitehead"><div class="wrap">
  <a class="brand" href="/">${esc(SITE.name)}</a>
  <nav aria-label="Site">${nav}</nav>
</div></header>
<main id="main" class="wrap">
${body}
</main>
${footer()}
</body>
</html>
`;
}
export function footer() {
  return `<footer class="sitefoot"><div class="wrap">
  <nav aria-label="Site information"><a href="/about/">About</a><a href="/standards/">Standards &amp; ethics</a><a href="/submit/">Submit a story</a><a href="/archive/">Archive</a><a href="/privacy/">Privacy</a><a href="/terms/">Contributor terms</a><a href="/feed.xml">RSS</a></nav>
  <p>© ${YEAR} ${esc(SITE.owner)}. Original articles © their authors, published under license; see our <a href="/terms/">contributor terms</a>. News summaries link to and credit their original publishers.</p>
</div></footer>`;
}

// ---------- articles ----------
async function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p));
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}
const problems = [];
async function loadArticles() {
  const list = [];
  for (const f of await walk(join(ROOT, "content", "articles"))) {
    const { meta, body } = parseDoc(await readFile(f, "utf8"));
    const rel = relative(join(ROOT, "content", "articles"), f).replace(/\\/g, "/");
    const slug = meta.slug || rel.split("/").pop().replace(/\.md$/, "");
    if (meta.draft === true) continue;
    if (!meta.title || !isDate(meta.date) || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) { problems.push(`${rel}: needs title, date (YYYY-MM-DD) and a lowercase slug`); continue; }
    const [y, m] = meta.date.split("-");
    const cats = (Array.isArray(meta.categories) ? meta.categories : [meta.categories]).filter(c => CATS[c]);
    list.push({
      ...meta, slug, body, y, m, categories: cats.length ? cats : ["policy"],
      updated: isDate(meta.updated) && meta.updated > meta.date ? meta.updated : "",
      corrections: (Array.isArray(meta.corrections) ? meta.corrections : []).filter(c => c && c.note),
      path: `/articles/${y}/${m}/${slug}/`,
    });
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

function articlePage(a) {
  const pub = `<time datetime="${a.date}">${fmtDate(a.date)}</time>`;
  const upd = a.updated ? ` · Updated <time datetime="${a.updated}">${fmtDate(a.updated)}</time>` : "";
  const img = a.image ? `<figure class="lead"><img src="${esc("/" + a.image.replace(/^\//, ""))}" alt="${esc(a.imageAlt || "")}" width="1200" height="628">${a.imageCredit ? `<figcaption>${esc(a.imageCredit)}</figcaption>` : ""}</figure>` : "";
  const corrections = a.corrections.length ? `<section class="corrections" aria-labelledby="corr">
  <h2 id="corr">Corrections</h2>
  ${a.corrections.map(c => `<p><strong>${isDate(c.date) ? `<time datetime="${c.date}">${fmtDate(c.date)}</time>` : "Correction"}:</strong> ${esc(c.note)}</p>`).join("\n  ")}
</section>` : "";
  const ld = {
    "@context": "https://schema.org", "@type": "NewsArticle", headline: a.title, description: a.summary || "",
    datePublished: a.date, dateModified: a.updated || a.date, mainEntityOfPage: abs(a.path),
    author: { "@type": "Person", name: a.byline || SITE.owner },
    publisher: { "@type": "Organization", name: SITE.name, url: SITE.url },
    ...(a.image ? { image: [abs(a.image)] } : {}),
  };
  const head = `<meta property="article:published_time" content="${a.date}">
${a.updated ? `<meta property="article:modified_time" content="${a.updated}">\n` : ""}${a.categories.map(c => `<meta property="article:section" content="${esc(CATS[c])}">`).join("\n")}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
  const body = `<article class="story">
  <p class="kicker">${a.categories.map(c => `<span>${esc(CATS[c])}</span>`).join("")}<span class="orig">Original reporting</span></p>
  <h1>${esc(a.title)}</h1>
  ${a.summary ? `<p class="dek">${esc(a.summary)}</p>` : ""}
  <p class="byline">${a.byline ? `By <strong>${esc(a.byline)}</strong> · ` : ""}${pub}${upd}</p>
  ${a.disclosure ? `<p class="disclosure"><strong>Disclosure:</strong> ${esc(a.disclosure)}</p>` : ""}
  ${img}
  <div class="prose">
${markdown(a.body)}
  </div>
  ${corrections}
  <p class="standards-note">We link to or name the source of every factual claim, and we correct errors openly. Read our <a href="/standards/">standards and corrections policy</a>. Spotted an error? <a href="/about/#contact">Tell us</a>.</p>
</article>`;
  return page({ title: `${a.title} | ${SITE.name}`, ogTitle: a.title, description: a.summary || a.title, path: a.path, body, head, ogType: "article", image: a.image, imageAlt: a.imageAlt || "" });
}

function listItem(a) {
  return `<li><a href="${a.path}">${esc(a.title)}</a><span class="meta">${a.byline ? `By ${esc(a.byline)} · ` : ""}<time datetime="${a.date}">${fmtDate(a.date)}</time>${a.updated ? " · Updated" : ""}</span>${a.summary ? `<p>${esc(a.summary)}</p>` : ""}</li>`;
}

// ---------- build ----------
const written = new Set();
async function out(rel, text) {
  const p = join(ROOT, rel);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, text);
  written.add(rel.replace(/\\/g, "/"));
}

const articles = await loadArticles();
for (const a of articles) await out(`articles/${a.y}/${a.m}/${a.slug}/index.html`, articlePage(a));

// Remove pages of articles whose source file is gone (an unpublished article).
async function prune(dir) {
  if (!existsSync(join(ROOT, dir))) return;
  for (const e of await readdir(join(ROOT, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) { await prune(p); if (!(await readdir(join(ROOT, p))).length) await rm(join(ROOT, p), { recursive: true }); }
    else if (e.name === "index.html" && !written.has(p)) await rm(join(ROOT, p));
  }
}

// Archive by month
const months = new Map();
for (const a of articles) { const k = `${a.y}/${a.m}`; if (!months.has(k)) months.set(k, []); months.get(k).push(a); }
const monthLinks = [...months.keys()].map(k => { const [y, m] = k.split("/"); return `<li><a href="/archive/${k}/">${monthName(y, m)}</a> <span class="meta">${months.get(k).length} ${months.get(k).length === 1 ? "article" : "articles"}</span></li>`; }).join("");
await out("archive/index.html", page({
  title: `Archive | ${SITE.name}`, description: `Original reporting from ${SITE.name}, by month.`, path: "/archive/",
  body: `<h1>Archive</h1>
<p class="lede">Our original reporting, newest first. Subscribe with <a href="/feed.xml">RSS</a>.</p>
${articles.length ? `<nav class="months" aria-label="Months"><h2>By month</h2><ul>${monthLinks}</ul></nav>
${[...months.entries()].map(([k, list]) => { const [y, m] = k.split("/"); return `<section aria-labelledby="m-${y}-${m}"><h2 id="m-${y}-${m}">${monthName(y, m)}</h2><ul class="alist">${list.map(listItem).join("")}</ul></section>`; }).join("\n")}`
    : `<p class="empty">No articles yet. Have a story about AI in higher education? <a href="/submit/">Submit it</a>.</p>`}`,
}));
for (const [k, list] of months) {
  const [y, m] = k.split("/");
  await out(`archive/${k}/index.html`, page({
    title: `${monthName(y, m)} | Archive | ${SITE.name}`, description: `Original reporting from ${monthName(y, m)}.`, path: `/archive/${k}/`,
    body: `<p class="crumbs"><a href="/archive/">Archive</a></p><h1>${monthName(y, m)}</h1><ul class="alist">${list.map(listItem).join("")}</ul>`,
  }));
}

// Site pages (Markdown or an HTML fragment)
const pagesDir = join(ROOT, "content", "pages");
for (const f of existsSync(pagesDir) ? await readdir(pagesDir) : []) {
  const m = /^([a-z0-9-]+)\.(md|html)$/.exec(f);
  if (!m) continue;
  const { meta, body } = parseDoc(await readFile(join(pagesDir, f), "utf8"));
  const html = m[2] === "md" ? markdown(body) : body;
  await out(`${m[1]}/index.html`, page({
    title: `${meta.title || m[1]} | ${SITE.name}`, description: meta.description || "", path: `/${m[1]}/`,
    body: `<div class="prose page"><h1>${esc(meta.title || m[1])}</h1>${meta.updated ? `<p class="meta">Last updated <time datetime="${esc(meta.updated)}">${fmtDate(meta.updated)}</time></p>` : ""}\n${html}</div>`,
    head: meta.noindex ? `<meta name="robots" content="noindex">` : "",
  }));
}
await prune("articles");
await prune("archive");

// RSS (original reporting)
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(SITE.name)}: original reporting</title>
<link>${esc(abs("/"))}</link>
<atom:link href="${esc(abs("/feed.xml"))}" rel="self" type="application/rss+xml"/>
<description>${esc(SITE.description)}</description>
<language>en-us</language>
${articles[0] ? `<lastBuildDate>${rfc822(articles.reduce((d, a) => (a.updated || a.date) > d ? (a.updated || a.date) : d, ""))}</lastBuildDate>` : ""}
${articles.slice(0, 50).map(a => `<item>
<title>${esc(a.title)}</title>
<link>${esc(abs(a.path))}</link>
<guid isPermaLink="true">${esc(abs(a.path))}</guid>
<pubDate>${rfc822(a.date)}</pubDate>
${a.byline ? `<dc:creator>${esc(a.byline)}</dc:creator>` : ""}
${a.categories.map(c => `<category>${esc(CATS[c])}</category>`).join("")}
<description>${esc(a.summary || "")}</description>
</item>`).join("\n")}
</channel>
</rss>
`;
await out("feed.xml", rss);

// Cards for the home page
await out("data/articles.json", JSON.stringify(articles.map(a => ({
  id: `a-${a.y}-${a.m}-${a.slug}`, original: true, title: a.title, summary: a.summary || "", byline: a.byline || "",
  date: a.date, updated: a.updated || "", category: a.categories[0], categories: a.categories, url: a.path,
  image: a.image ? "/" + a.image.replace(/^\//, "") : "", imageAlt: a.imageAlt || "", imageCredit: a.imageCredit || "",
})), null, 1) + "\n");

console.log(`build-site: ${articles.length} articles, ${months.size} months, ${written.size} files written`);
if (problems.length) { console.log("Problems:\n  " + problems.join("\n  ")); process.exitCode = 1; }
