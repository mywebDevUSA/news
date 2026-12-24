// Shared code for the submission and review functions (netlify/functions/submit.mjs, admin.mjs).
// Submissions are stored privately in Netlify Blobs (store "submissions"); published articles go to GitHub.
// Settings (Netlify → Project configuration → Environment variables):
//   GITHUB_TOKEN    fine-grained token for the news repo: Contents and Issues, read and write
//   ADMIN_PASSWORD  the password for /admin/
//   GITHUB_REPO     optional, default mywebDevUSA/news
//   GITHUB_BRANCH   optional, default dev (the branch articles are published to)
//   REVIEW_OWNER    optional, default mywebDevUSA (GitHub user tagged on new-submission notices)
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual, randomBytes } from "node:crypto";

export const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? "");
export const REPO = () => env("GITHUB_REPO") || "mywebDevUSA/news";
export const BRANCH = () => env("GITHUB_BRANCH") || "dev";
export const CATS = { free: "Free for .edu", tools: "Campus AI tools", research: "Research", policy: "Policy", careers: "Careers" };
export const LIMITS = { headline: 140, summary: 300, body: 60000, sources: 8000, byline: 100, email: 200, role: 150, details: 2000, url: 300, alt: 250, credit: 120 };
export const MAX_TOTAL = 5.8 * 1024 * 1024;  // Netlify functions accept about 6 MB per request

// Tests swap in an in-memory store and a fake GitHub with these.
let storeFactory = name => getStore({ name, consistency: "strong" });
export const setStoreFactory = f => { storeFactory = f; };
export const store = name => storeFactory(name);
let fetcher = (...a) => fetch(...a);
export const setFetch = f => { fetcher = f; };

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
export const hash = s => createHash("sha256").update(String(s)).digest("hex").slice(0, 32);
export const newId = () => `${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex")}`;
export const clean = (s, max) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
export const oneLine = s => String(s ?? "").replace(/\s*\n\s*/g, " ").trim();
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

// What kind of image the bytes really are (not what the browser claims).
export function imageKind(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: "image/png", ext: "png" };
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
}

// A few requests per hour per visitor, counted by a hash of their address (the address itself isn't kept).
export async function rateLimited(kind, ip, max) {
  const s = store("limits");
  const key = `${kind}/${hash(ip || "unknown")}/${new Date().toISOString().slice(0, 13)}`;
  const n = Number(await s.get(key) || 0);
  if (n >= max) return true;
  await s.set(key, String(n + 1));
  return false;
}

// Admin password check (constant-time), with a lockout after repeated failures.
export async function checkAdmin(req, ip) {
  const want = env("ADMIN_PASSWORD");
  if (!want) return { ok: false, status: 503, error: "The review page isn't set up yet: add ADMIN_PASSWORD in Netlify's environment variables." };
  const failKey = `adminfail/${hash(ip || "unknown")}/${new Date().toISOString().slice(0, 13)}`;
  const s = store("limits");
  if (Number(await s.get(failKey) || 0) >= 10) return { ok: false, status: 429, error: "Too many wrong passwords. Try again in an hour." };
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(hash(got)), b = Buffer.from(hash(want));
  if (got && timingSafeEqual(a, b)) return { ok: true };
  await s.set(failKey, String(Number(await s.get(failKey) || 0) + 1));
  return { ok: false, status: 401, error: "Wrong password." };
}

// ---------- GitHub ----------
export async function gh(path, opts = {}) {
  const token = env("GITHUB_TOKEN");
  if (!token) throw Object.assign(new Error("Publishing isn't set up yet: add GITHUB_TOKEN in Netlify's environment variables."), { status: 503 });
  const r = await fetcher(`https://api.github.com/repos/${REPO()}${path}`, {
    ...opts,
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "collegeainews-review", ...(opts.body ? { "content-type": "application/json" } : {}) },
  });
  if (r.status === 404 && opts.allow404) return null;
  if (!r.ok) {
    const msg = await r.text().catch(() => "");
    throw Object.assign(new Error(`GitHub said ${r.status}: ${msg.slice(0, 200)}`), { status: r.status === 401 || r.status === 403 ? 502 : r.status });
  }
  return r.status === 204 ? null : r.json();
}
// One commit with several files. files: [{ path, base64 }] or [{ path, text }]
export async function commitFiles(files, message) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(`/git/ref/heads/${BRANCH()}`);
    const head = ref.object.sha;
    const base = await gh(`/git/commits/${head}`);
    const tree = [];
    for (const f of files) {
      const blob = await gh(`/git/blobs`, { method: "POST", body: JSON.stringify({ content: f.base64 ?? Buffer.from(f.text, "utf8").toString("base64"), encoding: "base64" }) });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await gh(`/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
    const commit = await gh(`/git/commits`, { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [head] }) });
    try {
      await gh(`/git/refs/heads/${BRANCH()}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });
      return commit.sha;
    } catch (e) {
      if (e.status !== 422 || attempt === 2) throw e; // someone else pushed meanwhile: try again on top
    }
  }
}
export async function repoPaths(prefix) {
  const t = await gh(`/git/trees/${BRANCH()}?recursive=1`);
  return (t.tree || []).filter(x => x.type === "blob" && x.path.startsWith(prefix)).map(x => x.path);
}
export async function readRepoFile(path) {
  const f = await gh(`/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${BRANCH()}`, { allow404: true });
  return f ? Buffer.from(f.content, "base64").toString("utf8") : null;
}
export async function notify(text) {
  try {
    if (!env("GITHUB_TOKEN")) return false;
    await gh(`/issues`, { method: "POST", body: JSON.stringify({ title: "New article submission waiting for review", body: text, labels: ["submission"] }) });
    return true;
  } catch (e) { console.log("notice failed:", e.message); return false; }
}

// ---------- article files ----------
export const slugify = s => oneLine(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "") || "article";
const q = v => JSON.stringify(oneLine(v));
export function articleFile(a) {
  const lines = ["---", `title: ${q(a.title)}`, `slug: ${a.slug}`, `byline: ${q(a.byline)}`, `date: ${a.date}`];
  if (a.updated) lines.push(`updated: ${a.updated}`);
  lines.push(`categories: [${a.categories.join(", ")}]`, `summary: ${q(a.summary)}`);
  if (a.image) lines.push(`image: ${a.image}`, `imageAlt: ${q(a.imageAlt)}`, `imageCredit: ${q(a.imageCredit)}`);
  if (a.disclosure) lines.push(`disclosure: ${q(a.disclosure)}`);
  if (a.corrections && a.corrections.length) {
    lines.push("corrections:");
    for (const c of a.corrections) lines.push(`  - date: ${c.date}`, `    note: ${q(c.note)}`);
  }
  lines.push("---", "", String(a.body || "").trim(), "");
  return lines.join("\n");
}
function parseValue(v) {
  v = v.trim();
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(",").map(x => parseValue(x)).filter(x => x !== "");
  return v;
}
export function parseArticle(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const meta = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line), sub = /^\s{2,}([A-Za-z][\w-]*):\s*(.*)$/.exec(line), top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) { key = top[1]; meta[key] = top[2] === "" ? [] : parseValue(top[2]); continue; }
    if (item && key) { const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(item[1]); if (!Array.isArray(meta[key])) meta[key] = []; meta[key].push(kv ? { [kv[1]]: parseValue(kv[2]) } : parseValue(item[1])); continue; }
    if (sub && key && Array.isArray(meta[key]) && typeof meta[key].at(-1) === "object") meta[key].at(-1)[sub[1]] = parseValue(sub[2]);
  }
  meta.body = m[2].trim();
  meta.categories = Array.isArray(meta.categories) ? meta.categories : [meta.categories].filter(Boolean);
  meta.corrections = Array.isArray(meta.corrections) ? meta.corrections : [];
  return meta;
}
