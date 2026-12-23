#!/usr/bin/env node
// Finds stories in data/news.json that cover the same news, so the feed never shows two cards for one event.
//   node scripts/check-duplicates.mjs                 list pairs (exit code 1 if any are left to settle)
//   node scripts/check-duplicates.mjs --fix           merge the clear-cut ones: a "likely" pair where one copy
//                                                     is an automatic headline pull (curated: false)
//   node scripts/check-duplicates.mjs --merge KEEP DROP   same story: fold story DROP into story KEEP
//   node scripts/check-duplicates.mjs --distinct A B      different stories: stop flagging this pair
// A merged copy's headline and link are kept on the surviving story (alsoSeen), so the next headline pull
// recognizes it and doesn't add it back.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { findDuplicates, keeperOf, merge } from "./dupes.mjs";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "news.json");
const args = process.argv.slice(2);
const d = JSON.parse(await readFile(DATA, "utf8"));
const byId = id => d.items.find(i => i.id === id) || (console.error(`No story with id "${id}".`), process.exit(2));
const drop = id => { d.items = d.items.filter(i => i.id !== id); };
const save = () => writeFile(DATA, JSON.stringify(d, null, 1) + "\n");
const show = i => `${i.id}  (${i.source}, ${i.date}${i.curated ? "" : ", automatic"})\n      "${i.title}"`;

if (args[0] === "--merge") {
  const keep = byId(args[1]), gone = byId(args[2]);
  merge(keep, gone); drop(gone.id); await save();
  console.log(`Merged ${gone.id} into ${keep.id}.`); process.exit(0);
}
if (args[0] === "--distinct") {
  const a = byId(args[1]); byId(args[2]);
  (a.distinctFrom || (a.distinctFrom = [])).includes(args[2]) || a.distinctFrom.push(args[2]);
  await save(); console.log(`Marked ${args[1]} and ${args[2]} as different stories.`); process.exit(0);
}

let fixed = 0;
if (args.includes("--fix")) {
  for (;;) {
    const p = findDuplicates(d.items).find(p => p.level === "likely" && (!p.a.curated || !p.b.curated));
    if (!p) break;
    const keep = keeperOf(p.a, p.b), gone = keep === p.a ? p.b : p.a;
    merge(keep, gone); drop(gone.id); fixed++;
    console.log(`MERGED  ${gone.id} -> ${keep.id}  (${p.why}, score ${p.score.toFixed(2)})`);
  }
  if (fixed) await save();
}

const left = findDuplicates(d.items);
for (const p of left) {
  console.log(`${p.level === "likely" ? "SAME?   " : "CHECK   "}score ${p.score.toFixed(2)}, ${p.why}`);
  console.log(`   A  ${show(p.a)}\n   B  ${show(p.b)}`);
}
console.log(`${fixed ? `Merged ${fixed} pair(s). ` : ""}${left.length} pair(s) to settle.`);
process.exit(left.length ? 1 : 0);
