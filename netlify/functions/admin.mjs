// /api/admin/...: the review page's server side. Every request needs the admin password
// (header "Authorization: Bearer <password>").
//   GET    /api/admin/submissions            list submissions (newest first)
//   GET    /api/admin/submissions/:id        one submission
//   GET    /api/admin/image/:id/:n           a submitted image
//   POST   /api/admin/submissions/:id        save the editor's changes  { article: {...}, note }
//   POST   /api/admin/submissions/:id/publish   publish to GitHub (article + images, one commit)
//   POST   /api/admin/submissions/:id/reject    mark as not published
//   DELETE /api/admin/submissions/:id        delete a submission and its images
//   GET    /api/admin/articles               published articles in the repo
//   GET    /api/admin/articles/:y/:m/:slug   one published article
//   POST   /api/admin/articles/:y/:m/:slug   update it  { article: {...}, correction, markUpdated }
import {
  json, store, checkAdmin, commitFiles, repoPaths, readRepoFile, articleFile, parseArticle, slugify,
  today, oneLine, clean, CATS, LIMITS, BRANCH,
} from "../lib/shared.mjs";

const KEEP_DAYS = 90; // submissions not published are deleted after this long (see the privacy policy)

export default async (req, context) => {
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "";
  const auth = await checkAdmin(req, ip);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const parts = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  try {
    const [what, a, b, c] = parts;
    if (what === "submissions" && !a && req.method === "GET") return json({ ok: true, submissions: await listSubmissions() });
    if (what === "submissions" && a && !b && req.method === "GET") return json({ ok: true, submission: await getRecord(a) });
    if (what === "image" && a && b && req.method === "GET") return image(a, b);
    if (what === "submissions" && a && !b && req.method === "POST") return json({ ok: true, submission: await saveEdits(a, await req.json()) });
    if (what === "submissions" && a && b === "publish" && req.method === "POST") return json({ ok: true, ...(await publish(a, await req.json().catch(() => ({})))) });
    if (what === "submissions" && a && b === "reject" && req.method === "POST") return json({ ok: true, submission: await setStatus(a, "rejected") });
    if (what === "submissions" && a && !b && req.method === "DELETE") { await removeSubmission(a); return json({ ok: true }); }
    if (what === "articles" && !a && req.method === "GET") return json({ ok: true, articles: await listArticles() });
    if (what === "articles" && a && b && c && req.method === "GET") return json({ ok: true, article: await getArticle(a, b, c) });
    if (what === "articles" && a && b && c && req.method === "POST") return json({ ok: true, ...(await updateArticle(a, b, c, await req.json())) });
    return json({ ok: false, error: "Not found." }, 404);
  } catch (e) {
    console.log("admin error:", e.message);
    return json({ ok: false, error: e.message || "Something went wrong." }, e.status && e.status < 600 ? e.status : 500);
  }
};
export const config = { path: ["/api/admin", "/api/admin/*"] };

const subs = () => store("submissions");
const validId = id => /^\d{8}-[0-9a-f]{8}$/.test(id) || (() => { throw Object.assign(new Error("Unknown submission."), { status: 404 }); })();
async function getRecord(id) {
  validId(id);
  const r = await subs().get(`${id}/record`, { type: "json" });
  if (!r) throw Object.assign(new Error("Unknown submission."), { status: 404 });
  return r;
}
async function putRecord(r) { await subs().setJSON(`${r.id}/record`, r); return r; }

async function listSubmissions() {
  const { blobs } = await subs().list();
  const out = [];
  for (const b of blobs.filter(b => b.key.endsWith("/record"))) {
    const r = await subs().get(b.key, { type: "json" });
    if (!r) continue;
    // Privacy policy: submissions we don't publish are deleted after KEEP_DAYS.
    if (r.status !== "published" && Date.now() - Date.parse(r.receivedAt) > KEEP_DAYS * 864e5) { await removeSubmission(r.id); continue; }
    out.push({ id: r.id, status: r.status, receivedAt: r.receivedAt, title: r.article.title, byline: r.article.byline,
      categories: r.article.categories, published: r.published || null, isUpdate: !!r.original.updates });
  }
  return out.sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
}

async function image(id, n) {
  validId(id);
  if (!/^[123]$/.test(n)) return json({ ok: false, error: "Not found." }, 404);
  const got = await subs().getWithMetadata(`${id}/image${n}`, { type: "arrayBuffer" });
  if (!got) return json({ ok: false, error: "Not found." }, 404);
  return new Response(got.data, { headers: { "content-type": got.metadata?.type || "application/octet-stream", "cache-control": "private, no-store" } });
}

// The editor's working copy of an article, cleaned the same way every time.
function cleanArticle(a, images) {
  const cats = [...new Set((a.categories || []).filter(c => CATS[c]))];
  return {
    title: oneLine(clean(a.title, LIMITS.headline)), summary: oneLine(clean(a.summary, LIMITS.summary)),
    body: clean(a.body, LIMITS.body), byline: oneLine(clean(a.byline, LIMITS.byline)),
    categories: cats, disclosure: oneLine(clean(a.disclosure, LIMITS.details)),
    images: (images || []).map(im => {
      const e = (a.images || []).find(x => +x.n === +im.n) || {};
      return { n: im.n, alt: oneLine(clean(e.alt ?? im.alt, LIMITS.alt)), credit: oneLine(clean(e.credit ?? im.credit, LIMITS.credit)), use: e.use !== false };
    }),
  };
}
async function saveEdits(id, body) {
  const r = await getRecord(id);
  r.article = cleanArticle({ ...r.article, ...(body.article || {}) }, r.original.images);
  if (typeof body.note === "string") r.editorNote = clean(body.note, 4000);
  r.editedAt = new Date().toISOString();
  return putRecord(r);
}
async function setStatus(id, status) {
  const r = await getRecord(id);
  if (r.status === "published") throw Object.assign(new Error("This one is already published. Edit the article instead."), { status: 409 });
  r.status = status; r[`${status}At`] = new Date().toISOString();
  return putRecord(r);
}
async function removeSubmission(id) {
  validId(id);
  const s = subs();
  for (const k of ["record", "image1", "image2", "image3"]) await s.delete(`${id}/${k}`);
}

async function publish(id, body) {
  let r = await getRecord(id);
  if (body.article) r = await saveEdits(id, body);
  if (r.status === "published") throw Object.assign(new Error("Already published."), { status: 409 });
  const a = r.article;
  const missing = ["title", "summary", "body", "byline"].filter(k => !a[k]);
  if (!a.categories.length) missing.push("a category");
  if (missing.length) throw Object.assign(new Error(`Add ${missing.join(", ")} before publishing.`), { status: 400 });

  const date = today(), [y, m] = date.split("-");
  const existing = new Set((await repoPaths("content/articles/")).map(p => p.split("/").pop().replace(/\.md$/, "")));
  let slug = slugify(a.title), k = 2;
  while (existing.has(slug)) slug = `${slugify(a.title).slice(0, 64)}-${k++}`;
  const dir = `assets/articles/${y}/${m}/${slug}`;

  const files = [], used = a.images.filter(im => im.use);
  const figures = [];
  for (const [i, im] of used.entries()) {
    const meta = r.original.images.find(x => x.n === im.n);
    const got = await subs().get(`${id}/image${im.n}`, { type: "arrayBuffer" });
    if (!got || !meta) continue;
    const path = `${dir}/${i + 1}.${meta.ext}`;
    files.push({ path, base64: Buffer.from(got).toString("base64") });
    if (i > 0) figures.push(`![${im.alt.replace(/[\[\]]/g, "")}](${path} "${im.credit.replace(/"/g, "'")}")`);
  }
  const lead = used[0] && files[0];
  const md = articleFile({
    title: a.title, slug, byline: a.byline, date, categories: a.categories, summary: a.summary,
    image: lead ? files[0].path : "", imageAlt: lead ? used[0].alt : "", imageCredit: lead ? used[0].credit : "",
    disclosure: a.disclosure, body: [a.body, ...figures].join("\n\n"),
  });
  const mdPath = `content/articles/${y}/${m}/${slug}.md`;
  files.push({ path: mdPath, text: md });
  const sha = await commitFiles(files, `Publish article: ${a.title}`);
  r.status = "published";
  r.published = { at: new Date().toISOString(), date, slug, path: `/articles/${y}/${m}/${slug}/`, file: mdPath, commit: sha, branch: BRANCH() };
  await putRecord(r);
  return { submission: r, url: r.published.path };
}

async function listArticles() {
  const paths = (await repoPaths("content/articles/")).filter(p => p.endsWith(".md"));
  return paths.map(p => { const [, , y, m, file] = p.split("/"); return { y, m, slug: file.replace(/\.md$/, ""), path: `/articles/${y}/${m}/${file.replace(/\.md$/, "")}/` }; })
    .sort((a, b) => `${b.y}${b.m}`.localeCompare(`${a.y}${a.m}`) || a.slug.localeCompare(b.slug));
}
const articlePath = (y, m, slug) => {
  if (!/^\d{4}$/.test(y) || !/^\d{2}$/.test(m) || !/^[a-z0-9-]+$/.test(slug)) throw Object.assign(new Error("Unknown article."), { status: 404 });
  return `content/articles/${y}/${m}/${slug}.md`;
};
async function getArticle(y, m, slug) {
  const text = await readRepoFile(articlePath(y, m, slug));
  if (!text) throw Object.assign(new Error("Unknown article."), { status: 404 });
  return { y, m, slug, ...parseArticle(text) };
}
async function updateArticle(y, m, slug, body) {
  const path = articlePath(y, m, slug);
  const cur = await getArticle(y, m, slug);
  const e = body.article || {};
  const next = {
    ...cur,
    title: oneLine(clean(e.title ?? cur.title, LIMITS.headline)), summary: oneLine(clean(e.summary ?? cur.summary, LIMITS.summary)),
    body: clean(e.body ?? cur.body, LIMITS.body), byline: oneLine(clean(e.byline ?? cur.byline, LIMITS.byline)),
    categories: [...new Set((e.categories || cur.categories).filter(c => CATS[c]))],
    imageAlt: oneLine(clean(e.imageAlt ?? cur.imageAlt, LIMITS.alt)), imageCredit: oneLine(clean(e.imageCredit ?? cur.imageCredit, LIMITS.credit)),
    disclosure: oneLine(clean(e.disclosure ?? cur.disclosure, LIMITS.details)),
    slug, date: cur.date, // the address never changes
  };
  if (!next.categories.length) throw Object.assign(new Error("Keep at least one category."), { status: 400 });
  const correction = oneLine(clean(body.correction, LIMITS.details));
  if (correction) next.corrections = [...(cur.corrections || []), { date: today(), note: correction }];
  if (correction || body.markUpdated) next.updated = today();
  await commitFiles([{ path, text: articleFile(next) }], `${correction ? "Correct" : "Update"} article: ${next.title}`);
  return { article: next };
}
