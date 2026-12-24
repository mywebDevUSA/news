// Submission form: checks the fields, keeps a draft on this device, and sends the article for fact-checking.
// The server part (/api/submit) stores submissions privately; until it's switched on, the form says so.
(() => {
  const form = document.getElementById("subform");
  if (!form) return;
  const $ = id => document.getElementById(id);
  const status = $("formstatus"), errsum = $("errsum"), btn = $("sendbtn");
  const MAX_IMG = 25 * 1024 * 1024, TYPES = ["image/jpeg", "image/png", "image/webp"], MIN_BODY = 400;
  const DRAFT = "submitDraft";

  // ----- show the follow-up box for "Yes" answers -----
  const toggles = [["conflict", "conflict-more", "conflictDetails"], ["aiUse", "ai-more", "aiDetails"]];
  function syncToggles() {
    for (const [name, box, field] of toggles) {
      const yes = form.elements[name].value === "yes";
      $(box).hidden = !yes;
      $(field).required = yes;
    }
  }
  form.addEventListener("change", e => { if (e.target.type === "radio") syncToggles(); });

  // ----- draft kept on this device only (text fields, not images) -----
  const draftFields = ["headline", "summary", "body", "sources", "byline", "email", "role", "conflictDetails", "aiDetails", "updates", "updateNote", "alt1", "credit1", "alt2", "credit2", "alt3", "credit3"];
  function saveDraft() {
    const d = {};
    for (const n of draftFields) d[n] = form.elements[n].value;
    d.categories = [...form.querySelectorAll("input[name=categories]:checked")].map(x => x.value);
    d.conflict = form.elements.conflict.value; d.aiUse = form.elements.aiUse.value;
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {}
  }
  function loadDraft() {
    let d;
    try { d = JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) {}
    if (!d) return;
    for (const n of draftFields) if (d[n]) form.elements[n].value = d[n];
    for (const c of d.categories || []) { const el = form.querySelector(`input[name=categories][value="${c}"]`); if (el) el.checked = true; }
    for (const n of ["conflict", "aiUse"]) { const el = d[n] && form.querySelector(`input[name=${n}][value="${d[n]}"]`); if (el) el.checked = true; }
    status.textContent = "We restored the draft saved on this device.";
  }
  let t;
  form.addEventListener("input", () => { clearTimeout(t); t = setTimeout(saveDraft, 600); });
  form.addEventListener("change", saveDraft);

  // ----- checking -----
  function clearErrors() {
    form.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
    form.querySelectorAll(".err").forEach(el => {
      const target = form.querySelector(`[aria-describedby~="${el.id}"]`);
      if (target) target.setAttribute("aria-describedby", target.getAttribute("aria-describedby").replace(el.id, "").trim());
      el.remove();
    });
    errsum.hidden = true; errsum.innerHTML = "";
  }
  function flag(el, msg, errs) {
    const id = `err-${el.id || el.name}`;
    const p = document.createElement("p");
    p.className = "err"; p.id = id; p.textContent = msg;
    if (el.tagName === "FIELDSET") el.appendChild(p);
    else if (el.type === "checkbox") { const lab = el.closest("label"); lab.parentNode.insertBefore(p, lab); }
    else { const host = el.closest(".field"); host.insertBefore(p, el); }
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", `${el.getAttribute("aria-describedby") || ""} ${id}`.trim());
    errs.push({ id: el.id, msg });
  }
  function check() {
    clearErrors();
    const errs = [], f = form.elements, val = n => f[n].value.trim();
    const need = [["headline", "Add a headline."], ["summary", "Add a one- or two-sentence summary."], ["body", "Add the article text."],
      ["sources", "List your sources."], ["byline", "Add your name as it should appear on the article."]];
    for (const [n, msg] of need) if (!val(n)) flag(f[n], msg, errs);
    if (val("body") && val("body").length < MIN_BODY) flag(f.body, `The article text looks too short (under ${MIN_BODY} characters).`, errs);
    if (!val("email")) flag(f.email, "Add your email so our editor can reach you.", errs);
    else if (!f.email.checkValidity()) flag(f.email, "Enter an email address like name@example.edu.", errs);
    if (!form.querySelector("input[name=categories]:checked")) { const fs = $("cats"); fs.id = "cats"; flag(fs, "Choose at least one category.", errs); }
    for (const [name, label] of [["conflict", "Answer the conflict-of-interest question."], ["aiUse", "Answer the question about AI tools."]]) {
      if (!f[name].value) { const fs = form.querySelector(`input[name=${name}]`).closest("fieldset"); if (!fs.id) fs.id = `fs-${name}`; flag(fs, label, errs); }
    }
    if (f.conflict.value === "yes" && !val("conflictDetails")) flag(f.conflictDetails, "Describe the conflict of interest.", errs);
    if (f.aiUse.value === "yes" && !val("aiDetails")) flag(f.aiDetails, "Describe how you used AI tools.", errs);
    for (const k of [1, 2, 3]) {
      const file = f[`image${k}`].files[0];
      if (!file) continue;
      if (!TYPES.includes(file.type)) flag(f[`image${k}`], `Image ${k} must be a JPEG, PNG or WebP file.`, errs);
      else if (file.size > MAX_IMG) flag(f[`image${k}`], `Image ${k} is larger than 25 MB.`, errs);
      if (!val(`alt${k}`)) flag(f[`alt${k}`], `Describe image ${k} for readers who can't see it.`, errs);
      if (!val(`credit${k}`)) flag(f[`credit${k}`], `Say who took or owns image ${k}.`, errs);
    }
    if (val("updates") && !f.updates.checkValidity()) flag(f.updates, "Enter the full link, starting with https://.", errs);
    if (!f.standardsOk.checked) flag(f.standardsOk, "Confirm that your sources and figures are checked.", errs);
    if (!f.termsOk.checked) flag(f.termsOk, "Agree to the contributor terms to submit.", errs);
    if (errs.length) {
      errsum.innerHTML = `<h2>Please fix ${errs.length === 1 ? "this" : `these ${errs.length} things`}:</h2><ul>${errs.map(e => `<li><a href="#${e.id}">${e.msg}</a></li>`).join("")}</ul>`;
      errsum.hidden = false; errsum.focus();
    }
    return !errs.length;
  }
  errsum.addEventListener("click", e => {
    const a = e.target.closest("a[href^='#']");
    if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.getAttribute("href").slice(1));
    if (el) { const focusable = el.matches("input,textarea,select") ? el : el.querySelector("input,textarea,select"); (focusable || el).focus(); }
  });

  // ----- shrink large photos before sending (the server accepts about 6 MB per submission) -----
  async function shrink(file) {
    if (!file || !file.size || (file.size <= 1.2 * 1024 * 1024 && file.type !== "image/heic")) return file;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.85));
      return blob ? new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch (e) { return file; }
  }
  async function formWithSmallImages() {
    const fd = new FormData(form);
    let total = 0;
    for (const k of [1, 2, 3]) {
      const file = fd.get(`image${k}`);
      if (!file || !file.size) { fd.delete(`image${k}`); continue; }
      const small = await shrink(file);
      fd.set(`image${k}`, small, small.name);
      total += small.size;
    }
    if (total > 5.5 * 1024 * 1024) throw Object.assign(new Error("too big"), { tooBig: true });
    return fd;
  }

  // ----- sending -----
  form.addEventListener("submit", async e => {
    e.preventDefault();
    status.textContent = "";
    if (!check()) return;
    btn.disabled = true;
    status.textContent = "Sending your article…";
    try {
      const body = await formWithSmallImages();
      const r = await fetch("/api/submit", { method: "POST", body });
      if ([404, 405, 501].includes(r.status)) throw Object.assign(new Error("not ready"), { notReady: true });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) throw Object.assign(new Error(data.error || "send failed"), { server: data.error || "" });
      try { localStorage.removeItem(DRAFT); } catch (err) {}
      form.outerHTML = `<section class="standards-box" tabindex="-1" id="thanks"><h2>Thank you. Your article was sent.</h2>
        <p>Our editor will fact-check it and may email you with questions at the address you gave. We'll let you know before it's published.</p>
        <p>Your reference number is <strong>${String(data.id || "").replace(/[^\w-]/g, "")}</strong>.</p></section>`;
      document.getElementById("thanks").focus();
    } catch (err) {
      btn.disabled = false;
      status.textContent = err.notReady
        ? "Online submissions aren't switched on yet, so nothing was sent. Your draft is saved on this device; please try again soon."
        : err.tooBig ? "Your images are too large to send together (5 MB in total). Remove one or use smaller files."
        : err.server ? `Your article wasn't sent. ${err.server} Your draft is saved on this device.`
        : "Something went wrong and your article wasn't sent. Your draft is saved on this device; please try again in a few minutes.";
    }
  });

  loadDraft();
  syncToggles();
})();
