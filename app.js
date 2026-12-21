(() => {
  const $ = id => document.getElementById(id);
  const CATS = [["all", "All"], ["free", "Free for .edu"], ["tools", "Campus AI tools"], ["research", "Research"], ["policy", "Policy"], ["careers", "Careers"], ["saved", "Saved"]];
  const LABEL = { tools: "Campus AI tool", research: "Research", policy: "Policy", careers: "Careers" };

  let items = [], intro = null, filter = "all", query = "", lastSeen = 0, updatedAt = "";
  let dismissed = new Set();
  // Saved for later: full copies kept on this device, so they survive feed updates.
  let saved = [];
  try {
    lastSeen = +localStorage.getItem("seenAt") || 0;
    filter = localStorage.getItem("filter") || "all";
    dismissed = new Set(JSON.parse(localStorage.getItem("dismissed") || "[]"));
    saved = JSON.parse(localStorage.getItem("saved") || "[]").filter(x => x && x.key && x.data);
  } catch (e) {}
  if (!CATS.some(([k]) => k === filter)) filter = "all";

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Text from news.json may mark key words as **bold**; everything else stays plain text.
  const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const plain = s => String(s ?? "").replace(/\*\*/g, "");
  const storeSaved = () => { try { localStorage.setItem("saved", JSON.stringify(saved)); return true; } catch (e) { return false; } };
  const briefingKey = b => `briefing-${b.publishedAt || b.date || ""}`;
  const isSaved = key => saved.some(x => x.key === key);
  function toggleSave(key, type, data) {
    if (isSaved(key)) { saved = saved.filter(x => x.key !== key); storeSaved(); return false; }
    saved.unshift({ key, type, data, savedAt: Date.now() });
    if (!storeSaved()) { saved.shift(); toast("Couldn't save on this device. Storage may be full or turned off."); return null; }
    return true;
  }
  const saveDismissed = () => { try { localStorage.setItem("dismissed", JSON.stringify([...dismissed])); } catch (e) {} };
  const safeUrl = u => /^https:\/\//i.test(String(u || "")) ? String(u) : "";
  const fmt = (d, opts = { month: "short", day: "numeric", year: "numeric" }) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
    return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(undefined, opts) : "";
  };

  // Dates and times are shown relative to the reader's own clock and time zone,
  // so the page reads as current wherever it's opened.
  const rtf = (() => { try { return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }); } catch (e) { return null; } })();
  const localDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  const startOfToday = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const daysAgo = day => Math.round((startOfToday() - day) / 864e5);
  const cardDate = d => {
    const day = localDay(d);
    if (!day) return "";
    const n = daysAgo(day);
    return rtf && n >= 0 && n < 7 ? rtf.format(-n, "day") : fmt(d);
  };
  const timeAgo = iso => {
    const t = new Date(iso);
    if (isNaN(t) || !rtf) return "";
    const mins = Math.round((Date.now() - t) / 6e4);
    if (mins < 1) return rtf.format(0, "minute");
    if (mins < 60) return rtf.format(-mins, "minute");
    if (mins < 60 * 24) return rtf.format(-Math.round(mins / 60), "hour");
    return rtf.format(-Math.round(mins / 1440), "day");
  };
  const fullLocal = iso => { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" }); };
  function introLabel() {
    const pub = intro.publishedAt ? new Date(intro.publishedAt) : null;
    if (pub && !isNaN(pub)) {
      const n = daysAgo(new Date(pub.getFullYear(), pub.getMonth(), pub.getDate()));
      const day = n === 0 ? "Today's briefing" : n === 1 ? "Yesterday's briefing"
        : `Briefing from ${pub.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}`;
      return `${day} · published ${pub.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
    }
    return intro.date ? `Briefing for ${fmt(intro.date, { weekday: "long", month: "long", day: "numeric" })}` : "Today's briefing";
  }

  // Free-for-.edu first everywhere. In the Campus AI tools tab, tools that help instructors come next.
  const rank = i => {
    if (i.freeEdu) return 0;
    if (filter === "tools" && i.forInstructors) return 1;
    return i.category === "tools" ? 2 : i.category === "research" ? 3 : i.category === "careers" ? 4 : 5;
  };
  const matchCat = (i, k) => k === "all" || (k === "free" ? !!i.freeEdu : k === "tools" ? (i.category === "tools" || !!i.forInstructors) : i.category === k);
  const matchQ = i => !query || [i.title, i.summary, i.whyItMatters, i.source, i.offer, ...(i.tools || [])].join(" ").toLowerCase().includes(query);

  function list() {
    return items.filter(i => !dismissed.has(i.id) && matchCat(i, filter) && matchQ(i))
      .sort((a, b) => rank(a) - rank(b) || String(b.date).localeCompare(String(a.date)));
  }

  function card(i) {
    const isNew = lastSeen && +(i.addedAt || 0) > lastSeen;
    const u = safeUrl(i.url);
    return `<article class="card" id="story-${esc(i.id)}">
      ${filter === "saved" ? "" : `<button type="button" class="x" data-dismiss="${esc(i.id)}" aria-label="Dismiss: ${esc(plain(i.title))}" title="Dismiss">×</button>`}
      <div class="row">${i.freeEdu ? `<span class="tag free">Free with .edu</span>` : ""}${i.forInstructors ? `<span class="tag teach">For instructors</span>` : ""}<span class="tag">${esc(LABEL[i.category] || "News")}</span>${(i.tools || []).map(t => `<span class="tool">${esc(t)}</span>`).join("")}${isNew ? `<span class="new">New</span>` : ""}<span class="date" title="${esc(fmt(i.date))}">${esc(cardDate(i.date))}</span></div>
      ${i.offer ? `<div class="offer">${rich(i.offer)}</div>` : ""}
      <h3>${esc(plain(i.title))}</h3>
      ${i.summary ? `<p>${rich(i.summary)}</p>` : ""}
      ${i.whyItMatters ? `<div class="why"><h4>Why it matters</h4><p>${rich(i.whyItMatters)}</p></div>` : ""}
      <div class="actions">
        ${u ? `<a class="src" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span>Read at ${esc(i.source || "source")}</span> →</a>` : "<span></span>"}
        <span class="btns">
          <button type="button" class="save" data-save="${esc(i.id)}" aria-pressed="${isSaved(i.id)}">${isSaved(i.id) ? "Saved" : "Save"}</button>
          <button type="button" class="share" data-share="${esc(i.id)}" aria-haspopup="menu">Share</button>
        </span>
      </div>
    </article>`;
  }

  function briefingHTML(b, inSaved) {
    const paras = (b.paragraphs || []).filter(p => p && p.text);
    const key = briefingKey(b), on = isSaved(key);
    return `
      <div class="introtop">
        <p class="kicker"${b.publishedAt ? ` title="${esc(fullLocal(b.publishedAt))}"` : ""}>${esc(inSaved ? savedBriefingLabel(b) : introLabel())}</p>
        <button type="button" class="save on-yel" data-save-briefing="${esc(key)}" aria-pressed="${on}">${on ? "Saved" : "Save briefing"}</button>
      </div>
      ${b.title ? `<h2>${esc(b.title)}</h2>` : ""}
      ${paras.map(p => {
        const srcs = (p.sources || []).filter(s => safeUrl(s.url));
        return `<p>${rich(p.text)}${srcs.length ? ` <span class="srcs">${srcs.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name || "Source")}</a>`).join(" · ")}</span>` : ""}</p>`;
      }).join("")}
      ${inSaved ? "" : `<p class="signoff">That's it for today's briefing from our team. Check out other stories you might have missed below.</p>`}`;
  }
  function savedBriefingLabel(b) {
    const t = b.publishedAt ? new Date(b.publishedAt) : null;
    return t && !isNaN(t) ? `Saved briefing · ${t.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}` : "Saved briefing";
  }

  function renderIntro() {
    const el = $("intro");
    const paras = (intro && Array.isArray(intro.paragraphs)) ? intro.paragraphs.filter(p => p && p.text) : [];
    if (!paras.length || filter !== "all" || query) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = briefingHTML(intro, false);
  }

  function renderSaved() {
    const q = query;
    const entries = saved.map(x => x.type === "story" ? { ...x, data: items.find(i => i.id === x.key) || x.data } : x)
      .filter(x => !q || JSON.stringify(x.data).toLowerCase().includes(q));
    $("grid").innerHTML = entries.length
      ? entries.map(x => x.type === "briefing" ? `<article class="intro savedbrief">${briefingHTML(x.data, true)}</article>` : card(x.data)).join("")
      : `<div class="empty">${saved.length ? "No saved items match your search." : "Nothing saved yet. Tap <strong>Save</strong> on a story or on the day's briefing to keep it here on this device."}</div>`;
    $("restore").innerHTML = "";
  }

  function render() {
    $("chips").innerHTML = CATS.map(([k, l]) =>
      `<button type="button" data-k="${k}" aria-pressed="${k === filter}">${l}<span class="n">${k === "saved" ? saved.length : items.filter(i => !dismissed.has(i.id) && matchCat(i, k)).length}</span></button>`).join("");
    renderIntro();
    if (filter === "saved") { renderSaved(); return; }
    const l = list();
    $("grid").innerHTML = l.length ? l.map(card).join("") : `<div class="empty">${items.length ? "No stories here. Try another tab, or bring back stories you dismissed." : "No stories yet."}</div>`;
    const hidden = items.filter(i => dismissed.has(i.id)).length;
    $("restore").innerHTML = hidden ? `<button type="button" id="restoreBtn">Show ${hidden} dismissed ${hidden === 1 ? "story" : "stories"}</button>` : "";
  }

  function setMeta() {
    const ago = updatedAt ? timeAgo(updatedAt) : "";
    const el = $("meta");
    el.textContent = `${items.length} stories · Free-for-.edu tools first` + (ago ? ` · Updated ${ago}` : "");
    el.title = updatedAt ? fullLocal(updatedAt) : "";
  }

  $("chips").addEventListener("click", e => {
    const b = e.target.closest("button[data-k]");
    if (!b) return;
    filter = b.dataset.k;
    try { localStorage.setItem("filter", filter); } catch (err) {}
    render();
  });
  $("q").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); render(); });
  addEventListener("pagehide", () => { try { localStorage.setItem("seenAt", String(Date.now())); } catch (e) {} });


  // ---------- dismiss ----------
  let toastTimer;
  function toast(html) {
    const t = $("toast");
    t.innerHTML = html;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }
  function onSaveClick(e) {
    const s1 = e.target.closest("[data-save]");
    if (s1) {
      const id = s1.dataset.save;
      const it = items.find(i => i.id === id) || (saved.find(x => x.key === id) || {}).data;
      if (!it) return true;
      const r = toggleSave(id, "story", it);
      render();
      if (r === true) toast("Saved for later. Find it in the <strong>Saved</strong> tab.");
      else if (r === false) toast("Removed from Saved.");
      return true;
    }
    const s2 = e.target.closest("[data-save-briefing]");
    if (s2) {
      const key = s2.dataset.saveBriefing;
      const b = (intro && briefingKey(intro) === key) ? intro : (saved.find(x => x.key === key) || {}).data;
      if (!b) return true;
      const r = toggleSave(key, "briefing", b);
      render();
      if (r === true) toast("Briefing saved. Find it in the <strong>Saved</strong> tab.");
      else if (r === false) toast("Removed from Saved.");
      return true;
    }
    return false;
  }
  $("intro").addEventListener("click", onSaveClick);
  $("grid").addEventListener("click", e => {
    if (onSaveClick(e)) return;
    const x = e.target.closest("[data-dismiss]");
    if (x) {
      const id = x.dataset.dismiss;
      dismissed.add(id); saveDismissed(); render();
      toast(`Story dismissed. <button type="button" data-undo="${esc(id)}">Undo</button>`);
      return;
    }
    const sh = e.target.closest("[data-share]");
    if (sh) openShare(sh);
  });
  $("toast").addEventListener("click", e => {
    const u = e.target.closest("[data-undo]");
    if (u) { dismissed.delete(u.dataset.undo); saveDismissed(); render(); $("toast").hidden = true; }
  });
  $("restore").addEventListener("click", e => {
    if (e.target.closest("#restoreBtn")) { dismissed.clear(); saveDismissed(); render(); }
  });

  // ---------- share ----------
  // Links point back to this site (whatever domain it's on) and open the shared story.
  const storyUrl = id => `${location.origin}${location.pathname}#story-${encodeURIComponent(id)}`;
  const menu = $("sharemenu");
  let menuFor = null;
  function closeShare() { menu.hidden = true; if (menuFor) menuFor.setAttribute("aria-expanded", "false"); menuFor = null; }
  function openShare(btn) {
    if (menuFor === btn) { closeShare(); return; }
    const i = items.find(x => x.id === btn.dataset.share);
    if (!i) return;
    const url = storyUrl(i.id), title = plain(i.title);
    const text = `${title} — via AI in higher education`;
    const e = encodeURIComponent;
    const links = [
      ["X", `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`],
      ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`],
      ["LinkedIn", `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}`],
      ["WhatsApp", `https://wa.me/?text=${e(text + " " + url)}`],
      ["Text message", `sms:?&body=${e(text + " " + url)}`],
      ["Email", `mailto:?subject=${e(title)}&body=${e(text + "\n\n" + url)}`],
    ];
    menu.innerHTML = links.map(([n, h]) => `<a role="menuitem" href="${esc(h)}"${h.startsWith("https:") ? ` target="_blank" rel="noopener noreferrer"` : ""}>${n}</a>`).join("") +
      `<button type="button" role="menuitem" data-copy="${esc(url)}">Copy link</button>` +
      (navigator.share ? `<button type="button" role="menuitem" data-native>More options…</button>` : "");
    menu.dataset.title = title; menu.dataset.text = text; menu.dataset.url = url;
    const r = btn.getBoundingClientRect();
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    let left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    menu.style.left = `${left + scrollX}px`; menu.style.top = `${top + scrollY}px`;
    btn.setAttribute("aria-expanded", "true");
    menuFor = btn;
    menu.querySelector("a,button").focus();
  }
  menu.addEventListener("click", async e => {
    const c = e.target.closest("[data-copy]");
    if (c) {
      try { await navigator.clipboard.writeText(c.dataset.copy); toast("Link copied."); }
      catch (err) { toast(`Copy this link: ${esc(c.dataset.copy)}`); }
      closeShare(); return;
    }
    if (e.target.closest("[data-native]")) {
      const d = menu.dataset;
      closeShare();
      try { await navigator.share({ title: d.title, text: d.text, url: d.url }); } catch (err) {}
      return;
    }
    if (e.target.closest("a")) closeShare();
  });
  document.addEventListener("click", e => { if (menuFor && !menu.contains(e.target) && !e.target.closest("[data-share]")) closeShare(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && menuFor) { const b = menuFor; closeShare(); b.focus(); } });
  addEventListener("resize", closeShare);

  // ---------- open a shared story ----------
  function showLinkedStory() {
    const m = /^#story-(.+)$/.exec(location.hash);
    if (!m || !items.length) return;
    const id = decodeURIComponent(m[1]);
    if (!items.some(i => i.id === id)) return;
    if (dismissed.delete(id)) saveDismissed();
    filter = "all"; query = ""; $("q").value = "";
    render();
    const el = document.getElementById(`story-${id}`);
    if (el) {
      el.classList.add("hl");
      el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      setTimeout(() => el.classList.remove("hl"), 4000);
    }
  }
  addEventListener("hashchange", showLinkedStory);

  let lastLoad = 0, linkedShown = false;
  function load() {
    lastLoad = Date.now();
    return fetch("data/news.json", { cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(data => {
        items = (data.items || []).filter(i => i && i.title);
        intro = data.intro || null;
        updatedAt = data.updatedAt || "";
        setMeta();
        render();
        if (!linkedShown) { linkedShown = true; showLinkedStory(); }
      })
      .catch(() => {
        if (items.length) return;
        $("meta").textContent = location.protocol === "file:"
          ? "Open this through a web server to load stories (see README)."
          : "Couldn't load stories right now. Try refreshing.";
      });
  }

  render();
  load();
  // Keep "2 hours ago" labels current, and fetch the latest stories when a reader
  // comes back to a tab that has been open for a while.
  setInterval(() => { if (items.length && !document.hidden) { setMeta(); render(); } }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastLoad > 30 * 60000) load();
  });
})();
