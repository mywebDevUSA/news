#!/usr/bin/env node
// Checks data/news.json for British English (e.g. "marking" instead of "grading").
//   node scripts/check-style.mjs          list problems (exit code 1 if any need fixing)
//   node scripts/check-style.mjs --fix    replace the clear-cut ones in place, then list what's left
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { americanize, findBritish } from "./style.mjs";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "news.json");
const FIX = process.argv.includes("--fix");
const d = JSON.parse(await readFile(DATA, "utf8"));

const fields = [];
if (d.intro) {
  fields.push([d.intro, "title", "intro.title"]);
  (d.intro.paragraphs || []).forEach((p, n) => fields.push([p, "text", `intro.paragraph${n + 1}`]));
}
for (const it of d.items || []) for (const f of ["title", "summary", "whyItMatters", "offer"]) fields.push([it, f, `${it.id}.${f}`]);

let changed = 0;
if (FIX) for (const [obj, key] of fields) {
  const v = obj[key];
  if (typeof v === "string") { const nv = americanize(v); if (nv !== v) { obj[key] = nv; changed++; } }
}
if (changed) await writeFile(DATA, JSON.stringify(d, null, 1) + "\n");

let must = 0, review = 0;
for (const [obj, key, where] of fields) {
  for (const p of findBritish(obj[key])) {
    const isReview = p.suggestion.startsWith("check:");
    isReview ? review++ : must++;
    console.log(`${isReview ? "REVIEW" : "FIX"}  ${where}: "${p.word}" -> ${p.suggestion}`);
  }
}
console.log(`${changed ? `Fixed ${changed} field(s). ` : ""}${must} to fix, ${review} to review.`);
process.exit(must ? 1 : 0);
