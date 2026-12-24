// Review page: sign in, check submissions, edit, publish or reject them, and edit published articles.
// Talks to /api/admin/* (netlify/functions/admin.mjs). The password is kept for this browser tab only.
(() => {
  const $ = id => document.getElementById(id);
  const CATS = { free: "Free for .edu", tools: "Campus AI tools", research: "Research", policy: "Policy", careers: "Careers" };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const views = ["login", "listView", "subView", "artList", "artView"];
  let pw = sessionStorage.getItem("adminpw") || "";
  const imgUrls = [];

  function say(msg, bad) { const s = $("status"); s.textContent = msg || ""; s.classList.toggle("bad", !!bad); }
  function show(id) { for (const v of views) $(v).hidden = v !== id; $("logout").hidden = id === "login"; }

  async function api(path, opts = {}) {
    const r = await fetch(`/api/admin/${path}`, { ...opts, headers: { authorization: `Bearer ${pw}`, ...(opts.body ? { "content-type": "application/json" } : {}) } });
    if (r.status === 401) { pw = ""; sessionStorage.removeItem("adminpw"); show("login"); throw new Error("Wrong password."); }
    if (r.status === 404 && !r.headers.get("content-type")?.includes("json")) throw new Error("The review service isn't running yet. Check that the site has been deployed with its functions.");
    if (opts.raw) { if (!r.ok) throw new Error("Couldn't load the image."); return r; }
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok) throw new Error(data.error || `Something went wrong (${r.status}).`);
    return data;
  }

  // ---------- small Markdown preview (same rules as the article pages) ----------
  function inline(s) {
    let t = esc(s);
    t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, txt, href) => /^(https?:|mailto:|\/)/.test(href) ? `<a href="${href}">${txt}</a>` : txt);
    return t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  }
  function markdown(md) {
    const out = []; let para = [], list = null;
    const fp = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
    const fl = () => { if (list) { out.push(`<${list.tag}>${list.items.map(x => `<li>${inline(x)}</li>`).join("")}</${list.tag}>`); list = null; } };
    for (const raw of String(md || "").replace(/\r/g, "").split("\n")) {
      const line = raw.trimEnd(); let m;
      if (!line.trim()) { fp(); fl(); continue; }
      if ((m = /^(#{2,4})\s+(.*)$/.exec(line))) { fp(); fl(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
      if ((m = /^>\s?(.*)$/.exec(line))) { fp(); fl(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
      if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) { fp(); if (!list || list.tag !== "ul") { fl(); list = { tag: "ul", items: [] }; } list.items.push(m[1]); continue; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { fp(); if (!list || list.tag !== "ol") { fl(); list = { tag: "ol", items: [] }; } list.items.push(m[1]); continue; }
      fl(); para.push(line.trim());
    }
    fp(); fl(); return out.join("\n");
  }

  const fmt = iso => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  const catBoxes = (name, chosen) => `<fieldset class="checks"><legend>Categories (the card uses the first one checked)</legend>${Object.entries(CATS).map(([k, v]) => `<label><input type="checkbox" name="${name}" value="${k}"${chosen.includes(k) ? " checked" : ""}> ${v}</label>`).join("")}</fieldset>`;
  const field = (id, label, value, opts = {}) => opts.area
    ? `<div class="field"><label for="${id}">${label}</label>${opts.help ? `<p class="help">${opts.help}</p>` : ""}<textarea id="${id}" rows="${opts.rows || 3}">${esc(value)}</textarea></div>`
    : `<div class="field"><label for="${id}">${label}</label>${opts.help ? `<p class="help">${opts.help}</p>` : ""}<input type="text" id="${id}" value="${esc(value)}"></div>`;
  const checked = name => [...document.querySelectorAll(`input[name=${name}]:checked`)].map(x => x.value);

  // ---------- submissions ----------
  async function showList() {
    show("listView"); say("Loading submissions…");
    const { submissions } = await api("submissions");
    const label = { new: "New", rejected: "Not published", published: "Published" };
    $("subList").innerHTML = submissions.length
      ? `<ul class="sublist">${submissions.map(s => `<li><a href="#${s.id}"><span><span class="badge ${s.status}">${label[s.status] || s.status}</span>${s.isUpdate ? `<span class="badge">Update to an article</span>` : ""}</span><span class="t">${esc(s.title)}</span><span class="m">By ${esc(s.byline)} · received ${fmt(s.receivedAt)} · ${s.categories.map(c => CATS[c]).join(", ")}${s.published ? ` · published ${esc(s.published.date)}` : ""}</span></a></li>`).join("")}</ul>`
      : `<p class="empty">No submissions yet.</p>`;
    say(`${submissions.filter(s => s.status === "new").length} waiting for review.`);
  }

  async function showSubmission(id) {
    show("subView"); say("Loading…");
    const { submission: s } = await api(`submissions/${id}`);
    imgUrls.splice(0).forEach(u => URL.revokeObjectURL(u));
    const o = s.original, a = s.article;
    const imgs = await Promise.all(a.images.map(async im => {
      try { const r = await api(`image/${id}/${im.n}`, { raw: true }); const u = URL.createObjectURL(await r.blob()); imgUrls.push(u); return u; } catch { return ""; }
    }));
    const done = s.status === "published";
    $("subView").innerHTML = `
      <a class="back" href="#submissions">← All submissions</a>
      <h1>${esc(a.title)}</h1>
      <p class="fixed">Reference ${esc(s.id)} · received ${fmt(s.receivedAt)}${done ? ` · <strong>published</strong> at <a href="${esc(s.published.path)}">${esc(s.published.path)}</a> (edit it under Published articles)` : s.status === "rejected" ? " · marked not published" : ""}</p>
      <div class="reviewgrid">
        <form class="subform" id="editForm">
          ${field("e-title", "Headline", a.title)}
          ${field("e-summary", "Summary (cards and link previews)", a.summary, { area: true, rows: 2 })}
          ${field("e-byline", "Byline", a.byline)}
          ${catBoxes("e-cat", a.categories)}
          ${field("e-body", "Article text", a.body, { area: true, rows: 18, help: "Blank line between paragraphs. Links: [text](https://…). Subheadings: ## Heading." })}
          ${field("e-disclosure", "Disclosure (shown at the top of the article)", a.disclosure, { help: "For example, a conflict of interest the contributor reported. Leave empty if none." })}
          ${a.images.length ? `<fieldset><legend>Images (the first one used goes at the top)</legend>${a.images.map((im, i) => `
            <div class="imgedit">${imgs[i] ? `<img src="${imgs[i]}" alt="">` : "<span>(image unavailable)</span>"}
              <div>
                ${field(`e-alt${im.n}`, `Image ${im.n} description (alt text)`, im.alt)}
                ${field(`e-credit${im.n}`, `Image ${im.n} credit`, im.credit)}
                <div class="checks"><label><input type="checkbox" id="e-use${im.n}"${im.use ? " checked" : ""}> Use this image</label></div>
              </div></div>`).join("")}</fieldset>` : ""}
          ${field("e-note", "Private notes (fact-checking, questions for the contributor)", s.editorNote || "", { area: true, rows: 4 })}
          <div class="actionsrow">
            <button type="button" class="btn2" id="previewBtn">Preview</button>
            <button type="button" class="btn2" id="saveBtn">Save changes</button>
            ${done ? "" : `<button type="button" class="submitbtn" id="publishBtn">Publish</button>
            ${s.status === "rejected" ? "" : `<button type="button" class="btn2" id="rejectBtn">Don't publish</button>`}
            <button type="button" class="btn2 danger" id="deleteBtn">Delete</button>`}
          </div>
          <div id="previewBox"></div>
        </form>
        <aside class="contrib" aria-labelledby="ch">
          <h2 id="ch">From the contributor</h2>
          <dl>
            <dt>Name</dt><dd>${esc(o.byline)}${o.role ? `, ${esc(o.role)}` : ""}</dd>
            <dt>Email (private)</dt><dd><a href="mailto:${esc(o.email)}?subject=${encodeURIComponent(`Your submission: ${o.headline}`)}">${esc(o.email)}</a></dd>
            <dt>Sources</dt><dd>${esc(o.sources)}</dd>
            <dt>Conflict of interest</dt><dd>${o.conflict === "yes" ? `Yes: ${esc(o.conflictDetails)}` : "No"}</dd>
            <dt>Used AI tools</dt><dd>${o.aiUse === "yes" ? `Yes: ${esc(o.aiDetails)}` : "No"}</dd>
            ${o.updates ? `<dt>Updates a published article</dt><dd><a href="${esc(o.updates)}">${esc(o.updates)}</a>${o.updateNote ? `\n${esc(o.updateNote)}` : ""}</dd>` : ""}
            <dt>Agreed to</dt><dd>Sourcing standards and contributor terms, ${fmt(s.agreed?.at)}</dd>
            <dt>Their original headline</dt><dd>${esc(o.headline)}</dd>
          </dl>
        </aside>
      </div>`;
    const collect = () => ({
      title: $("e-title").value, summary: $("e-summary").value, byline: $("e-byline").value, body: $("e-body").value,
      disclosure: $("e-disclosure").value, categories: checked("e-cat"),
      images: a.images.map(im => ({ n: im.n, alt: $(`e-alt${im.n}`).value, credit: $(`e-credit${im.n}`).value, use: $(`e-use${im.n}`).checked })),
    });
    $("previewBtn").onclick = () => {
      const c = collect(), lead = c.images.find(im => im.use), li = lead ? imgs[a.images.findIndex(im => im.n === lead.n)] : "";
      $("previewBox").innerHTML = `<div class="preview" tabindex="-1" id="pv"><article class="story">
        <p class="kicker">${c.categories.map(k => `<span>${CATS[k]}</span>`).join("")}<span class="orig">Original reporting</span></p>
        <h1>${esc(c.title)}</h1><p class="dek">${esc(c.summary)}</p><p class="byline">By <strong>${esc(c.byline)}</strong> · today</p>
        ${c.disclosure ? `<p class="disclosure"><strong>Disclosure:</strong> ${esc(c.disclosure)}</p>` : ""}
        ${li ? `<figure class="lead"><img src="${li}" alt="${esc(lead.alt)}"><figcaption>${esc(lead.credit)}</figcaption></figure>` : ""}
        <div class="prose">${markdown(c.body)}</div></article></div>`;
      $("pv").focus();
    };
    $("saveBtn").onclick = async () => {
      try { say("Saving…"); await api(`submissions/${id}`, { method: "POST", body: JSON.stringify({ article: collect(), note: $("e-note").value }) }); say("Changes saved."); }
      catch (e) { say(e.message, true); }
    };
    if (!done) {
      $("publishBtn").onclick = async () => {
        const c = collect();
        if (!c.categories.length) return say("Choose at least one category before publishing.", true);
        if (!confirm(`Publish "${c.title}" now?\n\nIt will appear on the site in about 3 minutes.`)) return;
        try {
          say("Publishing…");
          const r = await api(`submissions/${id}/publish`, { method: "POST", body: JSON.stringify({ article: c, note: $("e-note").value }) });
          await showSubmission(id);
          say(`Published. It will be live at ${r.url} in about 3 minutes.`);
        } catch (e) { say(e.message, true); }
      };
      const rej = $("rejectBtn");
      if (rej) rej.onclick = async () => {
        if (!confirm("Mark this submission as not published? You can still publish it later; it's deleted automatically after 90 days.")) return;
        try { await api(`submissions/${id}/reject`, { method: "POST" }); await showSubmission(id); say("Marked as not published."); } catch (e) { say(e.message, true); }
      };
      $("deleteBtn").onclick = async () => {
        if (!confirm("Delete this submission and its images permanently?")) return;
        try { await api(`submissions/${id}`, { method: "DELETE" }); say("Deleted."); location.hash = "#submissions"; } catch (e) { say(e.message, true); }
      };
    }
    say(done ? "This submission is published." : "Check the facts and sources, edit if needed, then publish.");
    $("subView").querySelector("h1").setAttribute("tabindex", "-1");
    $("subView").querySelector("h1").focus();
  }

  // ---------- published articles ----------
  async function showArticles() {
    show("artList"); say("Loading articles…");
    const { articles } = await api("articles");
    $("artItems").innerHTML = articles.length
      ? `<ul class="sublist">${articles.map(x => `<li><a href="#article/${x.y}/${x.m}/${x.slug}"><span class="t">${esc(x.slug.replace(/-/g, " "))}</span><span class="m">${x.y}-${x.m} · ${esc(x.path)}</span></a></li>`).join("")}</ul>`
      : `<p class="empty">No published articles yet.</p>`;
    say(`${articles.length} published.`);
  }
  async function showArticle(y, m, slug) {
    show("artView"); say("Loading…");
    const { article: a } = await api(`articles/${y}/${m}/${slug}`);
    const path = `/articles/${y}/${m}/${slug}/`;
    $("artView").innerHTML = `
      <a class="back" href="#articles">← All published articles</a>
      <h1 tabindex="-1">${esc(a.title)}</h1>
      <p class="fixed">Published ${esc(a.date)}${a.updated ? ` · updated ${esc(a.updated)}` : ""} · <a href="${path}">${path}</a> (the address never changes)</p>
      <form class="subform" id="artForm">
        ${field("a-title", "Headline", a.title)}
        ${field("a-summary", "Summary", a.summary, { area: true, rows: 2 })}
        ${field("a-byline", "Byline", a.byline)}
        ${catBoxes("a-cat", a.categories)}
        ${field("a-body", "Article text", a.body, { area: true, rows: 18 })}
        ${a.image ? field("a-alt", "Top image description (alt text)", a.imageAlt) + field("a-credit", "Top image credit", a.imageCredit) : ""}
        ${field("a-disclosure", "Disclosure", a.disclosure)}
        ${(a.corrections || []).length ? `<div class="contrib"><h2>Corrections so far</h2>${a.corrections.map(c => `<p><strong>${esc(c.date)}:</strong> ${esc(c.note)}</p>`).join("")}</div>` : ""}
        ${field("a-correction", "Add a correction note (shown at the bottom of the article)", "", { area: true, rows: 3, help: "Say what was wrong and what's right, for example: “An earlier version misstated the number of courses surveyed. It was 42, not 24.” Adding a note also sets the Updated date." })}
        <div class="checks"><label><input type="checkbox" id="a-updated"> Mark as updated (show today's date as "Updated") even without a correction note</label></div>
        <div class="actionsrow"><button type="submit" class="submitbtn">Save to the site</button></div>
      </form>`;
    $("artView").querySelector("h1").focus();
    $("artForm").onsubmit = async e => {
      e.preventDefault();
      const body = { article: { title: $("a-title").value, summary: $("a-summary").value, byline: $("a-byline").value, body: $("a-body").value,
        categories: checked("a-cat"), disclosure: $("a-disclosure").value, ...(a.image ? { imageAlt: $("a-alt").value, imageCredit: $("a-credit").value } : {}) },
        correction: $("a-correction").value, markUpdated: $("a-updated").checked };
      if (!body.article.categories.length) return say("Keep at least one category.", true);
      try { say("Saving…"); await api(`articles/${y}/${m}/${slug}`, { method: "POST", body: JSON.stringify(body) }); await showArticle(y, m, slug); say("Saved. The article page updates in about 3 minutes."); }
      catch (err) { say(err.message, true); }
    };
  }

  // ---------- routing ----------
  async function route() {
    if (!pw) { show("login"); $("pw").focus(); return; }
    const h = location.hash.slice(1);
    try {
      let m;
      if (!h || h === "submissions") await showList();
      else if (h === "articles") await showArticles();
      else if ((m = /^article\/(\d{4})\/(\d{2})\/([a-z0-9-]+)$/.exec(h))) await showArticle(m[1], m[2], m[3]);
      else if (/^\d{8}-[0-9a-f]{8}$/.test(h)) await showSubmission(h);
      else await showList();
    } catch (e) { say(e.message, true); }
  }
  $("loginForm").onsubmit = async e => {
    e.preventDefault();
    pw = $("pw").value; $("pw").value = "";
    try { await api("submissions"); sessionStorage.setItem("adminpw", pw); route(); }
    catch (err) { say(err.message, true); if (!pw) show("login"); }
  };
  $("logout").onclick = () => { pw = ""; sessionStorage.removeItem("adminpw"); say("Signed out."); show("login"); };
  addEventListener("hashchange", route);
  route();
})();
