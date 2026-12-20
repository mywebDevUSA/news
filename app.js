(() => {
  const $ = id => document.getElementById(id);
  const CATS = [["all", "All"], ["free", "Free for .edu"], ["tools", "Campus AI tools"], ["research", "Research"], ["policy", "Policy"], ["careers", "Careers"]];
  const LABEL = { tools: "Campus AI tool", research: "Research", policy: "Policy", careers: "Careers" };

  let items = [], intro = null, filter = "all", query = "", lastSeen = 0, updatedAt = "";
  try {
    lastSeen = +localStorage.getItem("seenAt") || 0;
    filter = localStorage.getItem("filter") || "all";
  } catch (e) {}
  if (!CATS.some(([k]) => k === filter)) filter = "all";

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
    return items.filter(i => matchCat(i, filter) && matchQ(i))
      .sort((a, b) => rank(a) - rank(b) || String(b.date).localeCompare(String(a.date)));
  }

  function card(i) {
    const isNew = lastSeen && +(i.addedAt || 0) > lastSeen;
    const u = safeUrl(i.url);
    return `<article class="card">
      <div class="row">${i.freeEdu ? `<span class="tag free">Free with .edu</span>` : ""}${i.forInstructors ? `<span class="tag teach">For instructors</span>` : ""}<span class="tag">${esc(LABEL[i.category] || "News")}</span>${(i.tools || []).map(t => `<span class="tool">${esc(t)}</span>`).join("")}${isNew ? `<span class="new">New</span>` : ""}<span class="date" title="${esc(fmt(i.date))}">${esc(cardDate(i.date))}</span></div>
      ${i.offer ? `<div class="offer">${esc(i.offer)}</div>` : ""}
      <h3>${esc(i.title)}</h3>
      ${i.summary ? `<p>${esc(i.summary)}</p>` : ""}
      ${i.whyItMatters ? `<div class="why"><h4>Why it matters</h4><p>${esc(i.whyItMatters)}</p></div>` : ""}
      ${u ? `<a class="src" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span>Read at ${esc(i.source || "source")}</span> →</a>` : ""}
    </article>`;
  }

  function renderIntro() {
    const el = $("intro");
    const paras = (intro && Array.isArray(intro.paragraphs)) ? intro.paragraphs.filter(p => p && p.text) : [];
    if (!paras.length || filter !== "all" || query) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `
      <p class="kicker"${intro.publishedAt ? ` title="${esc(fullLocal(intro.publishedAt))}"` : ""}>${esc(introLabel())}</p>
      ${intro.title ? `<h2>${esc(intro.title)}</h2>` : ""}
      ${paras.map(p => {
        const srcs = (p.sources || []).filter(s => safeUrl(s.url));
        return `<p>${esc(p.text)}${srcs.length ? ` <span class="srcs">${srcs.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name || "Source")}</a>`).join(" · ")}</span>` : ""}</p>`;
      }).join("")}`;
  }

  function render() {
    $("chips").innerHTML = CATS.map(([k, l]) =>
      `<button type="button" data-k="${k}" aria-pressed="${k === filter}">${l}<span class="n">${items.filter(i => matchCat(i, k)).length}</span></button>`).join("");
    renderIntro();
    const l = list();
    $("grid").innerHTML = l.length ? l.map(card).join("") : `<div class="empty">${items.length ? "No stories match." : "No stories yet."}</div>`;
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

  let lastLoad = 0;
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
