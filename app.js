(() => {
  const $ = id => document.getElementById(id);
  const CATS = [["all", "All"], ["free", "Free for .edu"], ["tools", "Campus AI tools"], ["research", "Research"], ["policy", "Policy"]];
  const LABEL = { tools: "Campus AI tool", research: "Research", policy: "Policy" };

  let items = [], filter = "all", query = "", lastSeen = 0, updatedAt = "";
  try {
    lastSeen = +localStorage.getItem("seenAt") || 0;
    filter = localStorage.getItem("filter") || "all";
  } catch (e) {}
  if (!CATS.some(([k]) => k === filter)) filter = "all";

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = u => /^https:\/\//i.test(String(u || "")) ? String(u) : "";
  const fmt = d => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
    return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  };
  const rank = i => i.freeEdu ? 0 : i.category === "tools" ? 1 : i.category === "research" ? 2 : 3;
  const matchCat = (i, k) => k === "all" || (k === "free" ? !!i.freeEdu : i.category === k);
  const matchQ = i => !query || [i.title, i.summary, i.source, i.offer, ...(i.tools || [])].join(" ").toLowerCase().includes(query);

  function list() {
    return items.filter(i => matchCat(i, filter) && matchQ(i))
      .sort((a, b) => rank(a) - rank(b) || String(b.date).localeCompare(String(a.date)));
  }

  function meta(i) {
    const isNew = lastSeen && +(i.addedAt || 0) > lastSeen;
    return `<div class="row">${i.freeEdu ? `<span class="tag free">Free with .edu</span>` : ""}<span class="tag">${esc(LABEL[i.category] || "News")}</span>${(i.tools || []).map(t => `<span class="tool">${esc(t)}</span>`).join("")}${isNew ? `<span class="new">New</span>` : ""}<span class="date">${esc(fmt(i.date))}</span></div>${i.offer ? `<div class="offer">${esc(i.offer)}</div>` : ""}`;
  }
  function link(i) {
    const u = safeUrl(i.url);
    return u ? `<a class="src" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span>Read at ${esc(i.source || "source")}</span> →</a>` : "";
  }

  function render() {
    $("chips").innerHTML = CATS.map(([k, l]) =>
      `<button type="button" data-k="${k}" aria-pressed="${k === filter}">${l}<span class="n">${items.filter(i => matchCat(i, k)).length}</span></button>`).join("");
    const l = list();
    if (!l.length) {
      $("lead").innerHTML = "";
      $("grid").innerHTML = `<div class="empty">${items.length ? "No stories match." : "No stories yet."}</div>`;
      return;
    }
    const [first, ...rest] = l;
    $("lead").innerHTML = `<article class="lead">${meta(first)}<h2>${esc(first.title)}</h2>${first.summary ? `<p>${esc(first.summary)}</p>` : ""}${link(first)}</article>`;
    $("grid").innerHTML = rest.map(i => `<article class="card">${meta(i)}<h3>${esc(i.title)}</h3>${i.summary ? `<p>${esc(i.summary)}</p>` : ""}${link(i)}</article>`).join("");
  }

  function setMeta() {
    const d = updatedAt ? new Date(updatedAt) : null;
    $("meta").textContent = `${items.length} stories · Free-for-.edu tools first` +
      (d && !isNaN(d) ? ` · Updated ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "");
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

  render();
  fetch("data/news.json", { cache: "no-cache" })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(data => {
      items = (data.items || []).filter(i => i && i.title);
      updatedAt = data.updatedAt || "";
      setMeta();
      render();
    })
    .catch(() => {
      $("meta").textContent = location.protocol === "file:"
        ? "Open this through a web server to load stories (see README)."
        : "Couldn't load stories right now. Try refreshing.";
    });
})();
