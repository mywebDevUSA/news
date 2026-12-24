#!/usr/bin/env node
// Keeps a copy of every story that appears in data/news.json at data/stories/<id>.json, so links to a
// story (shared links, embeds in Canvas or email) still open it after it leaves the feed.
// A story merged into another (scripts/check-duplicates.mjs) gets a small file pointing to the one kept.
// Runs on GitHub after each headline pull and briefing push. Writes a file only when it changed.
//   node scripts/archive-stories.mjs              archive the current feed
//   node scripts/archive-stories.mjs FILE.json    also archive the stories in another copy of news.json
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "data", "stories");
const KEEP = ["id", "title", "sourceTitle", "summary", "whyItMatters", "category", "freeEdu", "forInstructors",
  "offer", "tools", "tags", "date", "source", "url", "sourceUrl", "curated"];
const safe = id => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,150}$/.test(id);

async function writeIfChanged(id, obj) {
  const path = join(DIR, `${id}.json`);
  const text = JSON.stringify(obj, null, 1) + "\n";
  if (existsSync(path) && (await readFile(path, "utf8")) === text) return false;
  await writeFile(path, text);
  return true;
}

await mkdir(DIR, { recursive: true });
const files = [join(ROOT, "data", "news.json"), ...process.argv.slice(2)];
// Links of copies merged away earlier (alsoSeen) -> the story that was kept.
const keptByUrl = new Map();
try {
  for (const it of JSON.parse(await readFile(files[0], "utf8")).items || [])
    for (const a of it.alsoSeen || []) if (a.url) keptByUrl.set(a.url, it.id);
} catch {}
let written = 0, redirects = 0;
for (const f of files) {
  let items = [];
  try { items = JSON.parse(await readFile(f, "utf8")).items || []; } catch { continue; }
  const isCurrent = f === files[0];
  for (const it of items) {
    if (!safe(it.id) || !it.title) continue;
    // An older copy from history never replaces a story that is archived already.
    if (!isCurrent && existsSync(join(DIR, `${it.id}.json`))) continue;
    const kept = !isCurrent && keptByUrl.get(it.url);
    if (kept && kept !== it.id) {  // a duplicate merged into a story that's in the feed
      if (await writeIfChanged(it.id, { id: it.id, mergedInto: kept })) redirects++;
      continue;
    }
    const copy = {};
    for (const k of KEEP) if (it[k] !== undefined && it[k] !== "") copy[k] = it[k];
    if (await writeIfChanged(it.id, copy)) written++;
    for (const gone of it.mergedIds || []) {
      if (safe(gone) && await writeIfChanged(gone, { id: gone, mergedInto: it.id })) redirects++;
    }
  }
}
console.log(`archive: ${written} stories saved, ${redirects} merged-story links updated`);
