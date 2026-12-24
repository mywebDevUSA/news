// POST /api/submit: receives an article submission from /submit/, checks it, stores it privately
// (Netlify Blobs, store "submissions"), and posts a GitHub notice with no draft details.
import { json, clean, oneLine, LIMITS, MAX_TOTAL, CATS, imageKind, newId, hash, store, rateLimited, notify, env } from "../lib/shared.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "";
  const size = Number(req.headers.get("content-length") || 0);
  if (size > MAX_TOTAL + 200000) return json({ ok: false, error: "The submission is too large. Use smaller images (5 MB in total)." }, 413);

  let f;
  try { f = await req.formData(); } catch { return json({ ok: false, error: "We couldn't read the form." }, 400); }
  const s = k => (typeof f.get(k) === "string" ? f.get(k) : "");

  // Hidden trap field: people never see it, bots fill it in. Pretend it worked.
  if (s("website").trim()) return json({ ok: true, id: newId() });
  if (await rateLimited("submit", ip, 5)) return json({ ok: false, error: "Too many submissions from this connection. Try again in an hour." }, 429);

  const fields = {
    headline: oneLine(clean(s("headline"), LIMITS.headline)),
    summary: oneLine(clean(s("summary"), LIMITS.summary)),
    body: clean(s("body"), LIMITS.body),
    sources: clean(s("sources"), LIMITS.sources),
    byline: oneLine(clean(s("byline"), LIMITS.byline)),
    email: oneLine(clean(s("email"), LIMITS.email)),
    role: oneLine(clean(s("role"), LIMITS.role)),
    conflict: s("conflict") === "yes" ? "yes" : s("conflict") === "no" ? "no" : "",
    conflictDetails: clean(s("conflictDetails"), LIMITS.details),
    aiUse: s("aiUse") === "yes" ? "yes" : s("aiUse") === "no" ? "no" : "",
    aiDetails: clean(s("aiDetails"), LIMITS.details),
    updates: oneLine(clean(s("updates"), LIMITS.url)),
    updateNote: clean(s("updateNote"), LIMITS.details),
    categories: [...new Set(f.getAll("categories").filter(c => CATS[c]))],
  };
  const problems = [];
  for (const k of ["headline", "summary", "body", "sources", "byline"]) if (!fields[k]) problems.push(`${k} is missing`);
  if (fields.body && fields.body.length < 400) problems.push("the article text is too short");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) problems.push("the email address isn't valid");
  if (!fields.categories.length) problems.push("choose at least one category");
  if (!fields.conflict) problems.push("answer the conflict-of-interest question");
  if (fields.conflict === "yes" && !fields.conflictDetails) problems.push("describe the conflict of interest");
  if (!fields.aiUse) problems.push("answer the question about AI tools");
  if (fields.aiUse === "yes" && !fields.aiDetails) problems.push("describe how you used AI tools");
  if (fields.updates && !/^https:\/\//.test(fields.updates)) problems.push("the update link must start with https://");
  if (s("standardsOk") !== "yes") problems.push("confirm the sourcing standards");
  if (s("termsOk") !== "yes") problems.push("agree to the contributor terms");

  const images = [];
  let total = 0;
  for (const n of [1, 2, 3]) {
    const file = f.get(`image${n}`);
    if (!file || typeof file === "string" || !file.size) continue;
    const buf = await file.arrayBuffer();
    total += buf.byteLength;
    const kind = imageKind(buf);
    if (!kind) { problems.push(`image ${n} isn't a JPEG, PNG or WebP image`); continue; }
    const alt = oneLine(clean(s(`alt${n}`), LIMITS.alt)), credit = oneLine(clean(s(`credit${n}`), LIMITS.credit));
    if (!alt) problems.push(`describe image ${n}`);
    if (!credit) problems.push(`credit image ${n}`);
    images.push({ n, buf, type: kind.type, ext: kind.ext, alt, credit, size: buf.byteLength });
  }
  if (total > MAX_TOTAL) problems.push("the images are larger than 5 MB in total");
  if (problems.length) return json({ ok: false, error: `Please fix: ${problems.join("; ")}.` }, 400);

  const id = newId();
  const subs = store("submissions");
  for (const im of images) await subs.set(`${id}/image${im.n}`, im.buf, { metadata: { type: im.type } });
  const record = {
    id, status: "new", receivedAt: new Date().toISOString(), from: hash(ip),
    original: { ...fields, images: images.map(({ n, type, ext, alt, credit, size }) => ({ n, type, ext, alt, credit, size })) },
    agreed: { standards: true, terms: true, at: new Date().toISOString() },
  };
  // The editor's working copy starts as the contributor's text.
  record.article = {
    title: fields.headline, summary: fields.summary, body: fields.body, byline: fields.byline,
    categories: fields.categories, disclosure: "", images: record.original.images.map(({ n, alt, credit }) => ({ n, alt, credit, use: true })),
  };
  await subs.setJSON(`${id}/record`, record);

  const site = new URL(req.url).origin; // the copy of the site the contributor used (live or preview)
  const owner = env("REVIEW_OWNER") || "mywebDevUSA";
  await notify(`@${owner} A new article submission is waiting for fact-checking.\n\nReference: **${id}**\n\nReview it on the review page${site ? `: ${site}/admin/#${id}` : " (/admin/)"}.\n\n_The draft itself is stored privately and isn't shown here._`);
  return json({ ok: true, id });
};

export const config = { path: "/api/submit" };
