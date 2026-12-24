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

  // ---------- icons (inline sprite in index.html, copied from assets/icons) ----------
  // One place to map topics to icons. Keys are the topic keys used by the tabs:
  //   free = "Free for .edu", tools = "Campus AI tools", research, policy, careers.
  const TOPIC_ICONS = { free: "freeForEdu", tools: "AItools", research: "research", policy: "policy", careers: "careers" };
  const DEV = /^(localhost|127\.0\.0\.1)$|^dev--/.test(location.hostname);
  const missingIcon = new Set();
  const svgUse = (id, cls) => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${id}"/></svg>`;
  function topicIcon(topic, cls = "ticon") {
    const id = TOPIC_ICONS[topic];
    if (!id) {
      if (DEV && topic && !missingIcon.has(topic)) { missingIcon.add(topic); console.info(`[icons] no icon for topic "${topic}"`); }
      return "";
    }
    return svgUse(id, cls);
  }
  // ---------- source favicons (files saved by scripts/favicons.py; never fetched from other sites) ----------
  let sources = {};
  const hostOf = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch (e) { return ""; } };
  // Match stories to sources by domain (ignoring "www."): the publisher's address if we have it,
  // else the story link; Google News links fall back to matching the source name.
  function sourceOf(i) {
    if (i.original) return { domain: "", name: i.byline ? `By ${i.byline}` : SITE_NAME, via: "", file: "", own: true };
    let d = hostOf(i.sourceUrl || "");
    if (!d) { d = hostOf(i.url || ""); if (d === "news.google.com") d = ""; }
    let e = d && sources[d];
    if (!e && i.source) {
      const n = i.source.trim().toLowerCase();
      const k = Object.keys(sources).find(k => (sources[k].name || "").toLowerCase() === n);
      if (k) { d = k; e = sources[k]; }
    }
    // "The Telegraph (via Yahoo Finance)" shows as "The Telegraph"; the site the link opens is kept in `via`.
    const full = i.source || (e && e.name) || d || "source";
    const m = /^(.*?)\s*\(via ([^)]*)\)\s*$/i.exec(full);
    return { domain: d, name: m ? m[1] : full, via: m ? m[2] : "", file: e && e.favicon && e.favicon !== "fallback" ? e.favicon : "" };
  }
  // Real favicons sit on a small white square; our own fallback already has its yellow tile.
  const FALLBACK_ICON = "favicon.svg";
  function favicon(src) {
    return src.file
      ? `<span class="fav"><img src="assets/favicons/${encodeURIComponent(src.file)}" width="16" height="16" alt="" loading="lazy" decoding="async"></span>`
      : `<img class="fav-own" src="${FALLBACK_ICON}" width="16" height="16" alt="" loading="lazy" decoding="async">`;
  }
  // A favicon file that fails to load quietly becomes our own icon.
  document.addEventListener("error", e => {
    const img = e.target;
    if (img && img.tagName === "IMG" && img.parentElement && img.parentElement.classList.contains("fav")) {
      const own = document.createElement("img");
      Object.assign(own, { className: "fav-own", src: FALLBACK_ICON, width: 16, height: 16, alt: "" });
      img.parentElement.replaceWith(own);
    }
  }, true);
  document.addEventListener("error", e => {
    const img = e.target, fig = img && img.tagName === "IMG" && img.parentElement;
    if (!fig || !fig.matches || !fig.matches(".thumb")) return;
    const c = fig.closest(".card");
    if (c) { fig.remove(); c.classList.remove("has-thumb"); }
  }, true);

  // ---------- card images (all topics) ----------
  // Article images are saved by scripts/thumbnails.py (data/thumbs.json, assets/thumbs/).
  // Stories without one get an AI illustration for their topic (data/illustrations.json).
  const IMAGE_TOPICS = new Set(["careers", "policy", "research", "tools"]);
  // Which illustration set a card uses: "Free for .edu" stories get the free set, others their category's.
  const imageTopic = i => (i.freeEdu && (illustrations.free || []).length ? "free" : i.category);
  let thumbs = {}, illustrations = {};
  const pickedIllustration = new Map();
  const hashStr = s => [...String(s)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  // Give each image-less card an illustration from its topic's set, stable per story. Within a topic,
  // no scene (base image) repeats until every scene has been used; after that, never the same as the
  // last two cards of that topic.
  function assignIllustrations(list) {
    pickedIllustration.clear();
    const state = {};
    for (const i of list) {
      if (!i || !IMAGE_TOPICS.has(i.category) || (thumbs[i.id] && thumbs[i.id].file)) continue;
      const topic = imageTopic(i);
      const set = illustrations[topic] || [];
      if (!set.length) continue;
      const st = state[topic] || (state[topic] = { bases: new Set(set.map(x => x.base)), used: new Set(), recent: [] });
      if (st.used.size >= st.bases.size) st.used = new Set(st.recent);
      let k = hashStr(i.id) % set.length;
      for (let n = 0; n < set.length && (st.used.has(set[k].base) || st.recent.includes(set[k].base)); n++) k = (k + 1) % set.length;
      const pick = set[k];
      pickedIllustration.set(i.id, { file: `${topic}/${pick.file}` });
      st.used.add(pick.base);
      st.recent.push(pick.base);
      if (st.recent.length > 2) st.recent.shift();
    }
  }
  // The card's image, if any: { src, credit }. Article image first, else the story's illustration.
  function imageOf(i, src) {
    if (i.original) return i.image ? { src: i.image, credit: i.imageCredit || `Image: ${SITE_NAME}` } : null;
    if (!IMAGE_TOPICS.has(i.category)) return null;
    const t = thumbs[i.id];
    if (t && t.file) return { src: `assets/thumbs/${encodeURIComponent(t.file)}`, credit: `Image: ${String(t.credit || src.name).replace(/\s*\(via [^)]*\)\s*$/i, "")}` }; // no "(via …)" on the image
    const il = pickedIllustration.get(i.id);
    return il ? { src: `assets/illustrations/${il.file.split("/").map(encodeURIComponent).join("/")}`, credit: "Image: Campus AI News" } : null;
  }
  // Images in the first row on screen load right away; the rest wait until they're near the screen.
  let eagerIds = new Set();
  const loadAttr = i => (eagerIds.has(i.id) ? `loading="eager" fetchpriority="high"` : `loading="lazy"`);
  // Full-width image above the card body.
  const cardImage = (i, im) => im ? `<figure class="thumb"><img src="${esc(im.src)}" width="750" height="393" alt="" ${loadAttr(i)} decoding="async"><figcaption>${esc(im.credit)}</figcaption></figure>` : "";
  const cards = list => { assignIllustrations(list); return list.map(card).join(""); };

  // ---------- topic sections (desktop and tablet) ----------
  // From about 740px wide the stories are grouped into topic sections with fixed 2- or 3-column grids
  // (see styles.css; on desktop a story with a strong article image opens each topic section as a two-column card). Phones keep the single list of cards.
  const SECTIONS = [["free", "Free for .edu"], ["tools", "Campus AI tools"], ["research", "Research"], ["policy", "Policy"], ["careers", "Careers"]];
  const wideMQ = window.matchMedia ? window.matchMedia("(min-width: 740px)") : { matches: false };
  // Desktop (3 columns): each topic section may open with a wide, two-column card. Only a story whose
  // own article image passed the strong-image checks (scripts/widecheck.py) gets it, never an illustration.
  const desktopMQ = window.matchMedia ? window.matchMedia("(min-width: 1160px)") : { matches: false };
  let wideIds = new Set();
  const WIDE_SEARCH = 6; // look for a strong image among this many top stories; none found = no wide card
  const strongImage = i => {
    if (i.original) return !!i.image; // our own reporting with our own image
    const t = thumbs[i.id];
    // Order: your own setting (wideHand), then a trusted publisher (wideTrusted), then the image checks.
    return !!(t && t.file && ("wideHand" in t ? t.wideHand : (t.wideTrusted === true || t.wide === true)));
  };
  // Put the highest-ranked of the top 6 stories with a strong image first in its section and mark it wide.
  const withWide = list => {
    if (!desktopMQ.matches) return list;
    const w = list.slice(0, WIDE_SEARCH).find(strongImage); // only the section's top stories
    if (!w) return list;
    wideIds.add(w.id);
    return [w, ...list.filter(i => i !== w)];
  };
  const sectionHTML = (topic, title, list, first) => {
    if (title) list = withWide(list);
    eagerIds = new Set(first ? list.slice(0, 3).map(i => i.id) : []);
    return `<section class="topicsec sec-${topic}"${title ? ` aria-labelledby="sec-${topic}"` : ` aria-label="Stories"`}>
      ${title ? `<header class="sechead">${topicIcon(topic, "secicon")}<h2 id="sec-${topic}">${esc(title)}</h2></header>` : ""}
      <div class="secgrid">${list.map(card).join("")}</div>
    </section>`;
  };
  // All stories: one section per topic, in tab order. A topic tab: one section. Seasonal lists: no header.
  function sectioned(list, k) {
    assignIllustrations(list);
    wideIds = new Set();
    let out;
    if (k === "all") {
      const groups = SECTIONS.map(([t, title]) => [t, title, list.filter(i => (primaryTopic(i) || "policy") === t)]).filter(g => g[2].length);
      const other = list.filter(i => !SECTIONS.some(([t]) => t === primaryTopic(i)));
      if (other.length) groups.push(["other", "More stories", other]);
      out = groups.map((g, n) => sectionHTML(g[0], g[1], g[2], n === 0)).join("");
    } else {
      const sec = SECTIONS.find(([t]) => t === k);
      out = sectionHTML(k, sec ? sec[1] : "", list, true);
    }
    eagerIds = new Set();
    return out;
  }
  const storyGrid = (list, k) => {
    const wide = !!wideMQ.matches;
    $("grid").classList.toggle("sectioned", wide);
    return wide ? sectioned(list, k) : cards(list);
  };

  // A story's primary topic: free-for-.edu offers first, otherwise its category.
  const primaryTopic = i => (i.freeEdu ? "free" : i.category);

  // ---------- seasonal hooks and world events (state) ----------
  const S = window.Seasonal;
  let hooksData = { hooks: [], fallback: null }, eventsData = [];
  let settings = {}, hookDismissed = new Set(), worldDismissed = new Set(), visits = 0;
  let hookView = null; // the hook whose stories are being shown, if any
  let archivedStory = null; // a story opened from a link after it left the feed
  try {
    settings = JSON.parse(localStorage.getItem("settings") || "{}") || {};
    hookDismissed = new Set(JSON.parse(localStorage.getItem("hookDismissed") || "[]"));
    worldDismissed = new Set(JSON.parse(localStorage.getItem("worldDismissed") || "[]"));
    visits = (+localStorage.getItem("visits") || 0) + 1;
    localStorage.setItem("visits", String(visits));
  } catch (e) {}
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // ---------- likes, reads and "Trending" (kept in this reader's browser only) ----------
  // likes: story id -> when it was liked. reads: story id -> times "Read at" was clicked.
  // Trending: in each topic, the story with the highest score over the past 7 days
  // (a like counts 2, each read click 1), if that score is at least TRENDING_MIN.
  const WEEK = 7 * 864e5, TRENDING_MIN = 1;
  let likes = {}, reads = {};
  try {
    likes = JSON.parse(localStorage.getItem("likes") || "{}") || {};
    reads = JSON.parse(localStorage.getItem("reads") || "{}") || {};
  } catch (e) {}
  const isLiked = id => !!likes[id];
  function trendScore(id) {
    const cut = Date.now() - WEEK;
    return (likes[id] > cut ? 2 : 0) + (reads[id] || []).filter(t => t > cut).length;
  }
  function noteRead(id) {
    const cut = Date.now() - WEEK;
    for (const k of Object.keys(reads)) { reads[k] = reads[k].filter(t => t > cut); if (!reads[k].length) delete reads[k]; }
    (reads[id] || (reads[id] = [])).push(Date.now());
    store("reads", reads);
  }
  let trendingIds = new Set();
  function computeTrending() {
    const best = {};
    for (const i of items) {
      if (dismissed.has(i.id)) continue;
      const sc = trendScore(i.id);
      if (sc < TRENDING_MIN) continue;
      const t = primaryTopic(i) || "other";
      if (!best[t] || sc > best[t].sc) best[t] = { id: i.id, sc };
    }
    trendingIds = new Set(Object.values(best).map(b => b.id));
  }
  const HEART = `<svg class="uicon heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.6-4.7-7.6-10.2A4.3 4.3 0 0 1 8.7 5.7c1.4 0 2.6.7 3.3 1.8.7-1.1 1.9-1.8 3.3-1.8a4.3 4.3 0 0 1 4.3 4.4c0 5.5-7.6 10.2-7.6 10.2z"/></svg>`;
  // ?asof=2027-03-15 previews the page as of another day (for checking the seasonal notes).
  const today = () => {
    const m = /[?&]asof=(\d{4}-\d{2}-\d{2})/.exec(location.search);
    return (m && S && S.parseYMD(m[1])) || new Date();
  };
  const activeHooks = () => S ? S.activeHooks(hooksData.hooks, today(), settings, hookDismissed) : [];
  const heroHook = () => { const a = activeHooks(); return a.length ? a[0].hook : null; };
  const fits = (i, h) => !!(S && h && S.matches(i, h));

  const findStory = id => items.find(x => x.id === id) || (archivedStory && archivedStory.id === id ? archivedStory : null) || (saved.find(x => x.key === id) || {}).data;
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
  // Stories that fit this week's seasonal note come right after free-for-.edu ones. Nothing is hidden.
  let boostHook = null;
  const rank = i => {
    if (i.original && Date.now() - (i.addedAt || 0) < 14 * 864e5) return -1; // our reporting from the last 2 weeks leads
    if (i.freeEdu) return 0;
    if (boostHook && fits(i, boostHook)) return 0.5;
    if (filter === "tools" && i.forInstructors) return 1;
    return i.category === "tools" ? 2 : i.category === "research" ? 3 : i.category === "careers" ? 4 : 5;
  };
  const matchCat = (i, k) => k === "all" || (k === "free" ? !!i.freeEdu : k === "tools" ? (i.category === "tools" || !!i.forInstructors) : i.category === k);
  const matchQ = i => !query || [i.title, i.summary, i.whyItMatters, i.source, i.byline, i.offer, ...(i.tools || [])].join(" ").toLowerCase().includes(query);

  function list() {
    boostHook = heroHook();
    return items.filter(i => !dismissed.has(i.id) && matchCat(i, filter) && matchQ(i))
      .sort((a, b) => rank(a) - rank(b) || String(b.date).localeCompare(String(a.date)));
  }

  function card(i) {
    const isNew = lastSeen && +(i.addedAt || 0) > lastSeen;
    const u = safeUrl(i.url);
    const src = sourceOf(i);
    const im = imageOf(i, src);
    const trend = trendingIds.has(i.id);
    return `<article class="card${im ? " has-thumb" : ""}${wideIds.has(i.id) ? " wide" : ""}${trend ? " trending" : ""}" id="story-${esc(i.id)}">
      ${trend ? `<span class="trend">Trending</span>` : ""}
      ${cardImage(i, im)}
      ${filter === "saved" || (archivedStory && archivedStory.id === i.id) ? "" : `<button type="button" class="x" data-dismiss="${esc(i.id)}" aria-label="Dismiss: ${esc(plain(i.title))}" title="Dismiss">×</button>`}
      <div class="row">${topicIcon(primaryTopic(i))}<strong class="topicname">${esc(i.freeEdu ? "Free with .edu" : (LABEL[i.category] || "News"))}</strong>${i.freeEdu && LABEL[i.category] ? `<span class="dot" aria-hidden="true">·</span><span class="subtopic">${esc(LABEL[i.category])}</span>` : ""}${i.original ? `<span class="tag orig">Original reporting</span>` : ""}${i.forInstructors ? `<span class="tag teach">For instructors</span>` : ""}${(i.tools || []).map(t => `<span class="tool">${esc(t)}</span>`).join("")}${isNew ? `<span class="new">New</span>` : ""}</div>
      ${i.offer ? `<div class="offer">${rich(i.offer)}</div>` : ""}
      <h3>${esc(plain(i.title))}</h3>
      <div class="srcline">${favicon(src)}<span class="srcname">${esc(src.name)}</span><span class="dot" aria-hidden="true">·</span><span class="date" title="${esc(fmt(i.date))}">${esc(cardDate(i.date))}</span></div>
      ${i.summary ? `<p>${rich(i.summary)}</p>` : ""}
      ${i.whyItMatters ? `<div class="why"><h4>Why it matters</h4><p>${rich(i.whyItMatters)}</p></div>` : ""}
      <div class="actions">
        ${i.original ? `<a class="src" href="${esc(i.url)}">Read the article <span aria-hidden="true">→</span></a>` : u ? `<a class="src" href="${esc(u)}" target="_blank" rel="noopener noreferrer"${src.via ? ` title="Opens on ${esc(src.via)}"` : ""}><span class="lead">Read at ${favicon(src)}</span> <span class="srcto">${esc(src.name)}</span> <span aria-hidden="true">→</span></a>` : "<span></span>"}
        <span class="btns">
          <button type="button" class="like" data-like="${esc(i.id)}" aria-pressed="${isLiked(i.id)}">${HEART}<span>${isLiked(i.id) ? "Liked" : "Like"}</span></button>
          <button type="button" class="save" data-save="${esc(i.id)}" aria-pressed="${isSaved(i.id)}">${svgUse("saved", "uicon")}<span>${isSaved(i.id) ? "Saved" : "Save"}</span></button>
          <button type="button" class="share" data-share="${esc(i.id)}" aria-haspopup="menu">Share</button>
          <button type="button" class="share" data-embed="${esc(i.id)}" aria-haspopup="dialog">Embed</button>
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
        <button type="button" class="save on-accent" data-save-briefing="${esc(key)}" aria-pressed="${on}">${on ? "Saved" : "Save briefing"}</button>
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
    assignIllustrations(entries.filter(x => x.type !== "briefing").map(x => x.data));
    $("grid").classList.remove("sectioned");
    $("grid").innerHTML = entries.length
      ? entries.map(x => x.type === "briefing" ? `<article class="intro savedbrief">${briefingHTML(x.data, true)}</article>` : card(x.data)).join("")
      : `<div class="empty">${saved.length ? "No saved items match your search." : "Nothing saved yet. Tap <strong>Save</strong> on a story or on the day's briefing to keep it here on this device."}</div>`;
    $("restore").innerHTML = "";
  }

  // ---------- seasonal notes ----------
  const pick = (arr, salt) => arr && arr.length ? arr[(visits + salt) % arr.length] : "";
  const hash = s => [...String(s)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  function renderHooks() {
    const el = $("hooks");
    if (filter !== "all" || query || hookView || !S) { el.hidden = true; return; }
    const act = activeHooks();
    const hero = act[0] || null, also = act[1] || null;
    const h = hero ? hero.hook : hooksData.fallback;
    if (!h || (!hero && hookDismissed.has(`evergreen@${S.ymd(today())}`))) { el.hidden = true; return; }
    const key = hero ? hero.key : `evergreen@${S.ymd(today())}`;
    const cta = h.cta ? `<button type="button" class="hookcta" data-hookcta="${esc(h.id)}">${esc(h.cta.label)} →</button>` : "";
    el.innerHTML = `<article class="hook">
        <button type="button" class="x" data-hookx="${esc(key)}" aria-label="Hide this note" title="Hide this note">×</button>
        <p class="hookkick">This week on campus</p>
        <h2>${esc(h.title)}</h2>
        <p>${rich(pick(h.blurbs, hash(h.id)))}</p>
        ${cta}
      </article>
      ${also ? `<p class="also"><span>Also this week:</span> <strong>${esc(also.hook.title)}</strong>${also.hook.cta ? ` <button type="button" class="linkbtn" data-hookcta="${esc(also.hook.id)}">${esc(also.hook.cta.label)}</button>` : ""} <button type="button" class="linkbtn dim" data-hookx="${esc(also.key)}" aria-label="Hide: ${esc(also.hook.title)}">Hide</button></p>` : ""}`;
    el.hidden = false;
  }

  function hookList(h) {
    const live = items.filter(i => !dismissed.has(i.id));
    const tag = h.cta && h.cta.tag;
    if (tag === "digest") { // what you missed: the last two weeks, newest first
      const cut = S.ymd(new Date(today() - 14 * 864e5));
      return live.filter(i => String(i.date) >= cut).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }
    if (tag === "year-in-review") { // the biggest recent stories: free offers and annotated stories first
      return live.slice().sort((a, b) => (!!b.freeEdu - !!a.freeEdu) || (!!b.whyItMatters - !!a.whyItMatters) || String(b.date).localeCompare(String(a.date))).slice(0, 24);
    }
    return live.filter(i => fits(i, h) || (tag && (i.tags || []).includes(tag)))
      .sort((a, b) => (!!b.freeEdu - !!a.freeEdu) || String(b.date).localeCompare(String(a.date)));
  }
  function renderHookView() {
    const h = hookView, l = hookList(h);
    $("hookview").hidden = false;
    $("hookview").innerHTML = `<div><p class="hookkick">This week on campus</p><h2>${esc(h.cta ? h.cta.label : h.title)}</h2></div>
      <button type="button" class="share" data-hookback>← All stories</button>`;
    $("grid").innerHTML = l.length ? storyGrid(l, "hook")
      : `<div class="empty">No stories on this yet. New ones arrive with each briefing. <button type="button" class="linkbtn" data-hookback>See all stories</button></div>`;
    $("restore").innerHTML = "";
  }

  // ---------- around the world ----------
  function renderWorld() {
    const el = $("world");
    const s = S ? S.settingsWithDefaults(settings) : { world: false };
    const ev = s.world && S ? S.activeEvent(eventsData, today(), worldDismissed) : null;
    if (!ev) { el.hidden = true; return; }
    el.innerHTML = `<div class="wrap"><span class="wkick">Around the world</span>
      <span class="wtext"><span aria-hidden="true">${esc(ev.emoji || "")}</span> <strong>${esc(ev.label)}</strong>${ev.location ? ` · ${esc(ev.location)}` : ""}. ${esc(ev.line)}</span>
      <button type="button" class="x" data-worldx="${esc(ev.id)}" aria-label="Hide this line" title="Hide">×</button></div>`;
    el.hidden = false;
  }
  $("world").addEventListener("click", e => {
    const x = e.target.closest("[data-worldx]");
    if (x) { worldDismissed.add(x.dataset.worldx); store("worldDismissed", [...worldDismissed]); renderWorld(); }
  });

  function render() {
    if (filter !== "all" || query) hookView = null;
    computeTrending();
    renderWorld();
    renderHooks();
    $("hookview").hidden = !hookView;
    $("chips").innerHTML = CATS.map(([k, l]) =>
      `<button type="button" data-k="${k}" aria-pressed="${k === filter}">${k === "saved" ? svgUse("saved", "uicon") : k === "all" ? "" : topicIcon(k, "cicon")}<span>${l}</span><span class="n">${k === "saved" ? saved.length : items.filter(i => !dismissed.has(i.id) && matchCat(i, k)).length}</span></button>`).join("");
    renderIntro();
    if (archivedStory) {
      $("intro").hidden = true;
      $("grid").classList.remove("sectioned");
      assignIllustrations([archivedStory]);
      $("grid").innerHTML = `<div class="archivehead"><p>This story is from our archive. It's no longer in the latest news.</p>
        <button type="button" class="share" data-archiveback>← Latest stories</button></div>${card(archivedStory)}`;
      return;
    }
    if (hookView) { $("intro").hidden = true; renderHookView(); return; }
    if (filter === "saved") { renderSaved(); return; }
    const l = list();
    $("grid").innerHTML = l.length ? storyGrid(l, filter) : `<div class="empty">${items.length ? "No stories here. Try another tab, or bring back stories you dismissed." : "No stories yet."}</div>`;
    const hidden = items.filter(i => dismissed.has(i.id)).length;
    $("restore").innerHTML = hidden ? `<button type="button" id="restoreBtn">Show ${hidden} dismissed ${hidden === 1 ? "story" : "stories"}</button>` : "";
  }

  // Re-draw when the window crosses the phone/tablet width (sections on, sections off).
  if (wideMQ.addEventListener) wideMQ.addEventListener("change", () => { if (items.length) render(); });
  if (desktopMQ.addEventListener) desktopMQ.addEventListener("change", () => { if (items.length) render(); });

  function setMeta() {
    const ago = updatedAt ? timeAgo(updatedAt) : "";
    const el = $("meta");
    el.textContent = `${items.length} stories · Free-for-.edu tools first` + (ago ? ` · Updated ${ago}` : "");
    el.title = updatedAt ? fullLocal(updatedAt) : "";
  }

  $("chips").addEventListener("click", e => {
    if (archivedStory && e.target.closest("[data-k]")) { archivedStory = null; history.replaceState(null, "", location.pathname + location.search); }
    const b = e.target.closest("button[data-k]");
    if (!b) return;
    filter = b.dataset.k; hookView = null;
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
      const it = findStory(id);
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
  // "Read at" clicks (including middle-click / open in new tab) count toward Trending.
  const onRead = e => {
    const a = e.target.closest("a.src");
    const c = a && a.closest(".card[id^='story-']");
    if (c) noteRead(c.id.slice(6));
  };
  $("grid").addEventListener("click", onRead);
  $("grid").addEventListener("auxclick", e => { if (e.button === 1) onRead(e); });
  $("grid").addEventListener("click", e => {
    const lk = e.target.closest("[data-like]");
    if (lk) {
      const id = lk.dataset.like;
      if (likes[id]) delete likes[id]; else likes[id] = Date.now();
      store("likes", likes);
      render();
      const again = document.querySelector(`[data-like="${CSS.escape(id)}"]`);
      if (again) again.focus();
      return;
    }
    if (e.target.closest("[data-archiveback]")) {
      archivedStory = null;
      history.replaceState(null, "", location.pathname + location.search);
      render(); window.scrollTo(0, 0);
      return;
    }
    if (onSaveClick(e) || onHookClick(e)) return;
    const x = e.target.closest("[data-dismiss]");
    if (x) {
      const id = x.dataset.dismiss;
      dismissed.add(id); saveDismissed(); render();
      toast(`Story dismissed. <button type="button" data-undo="${esc(id)}">Undo</button>`);
      return;
    }
    const sh = e.target.closest("[data-share]");
    if (sh) openShare(sh);
    const em = e.target.closest("[data-embed]");
    if (em) openEmbed(em.dataset.embed, em);
  });
  $("toast").addEventListener("click", e => {
    const u = e.target.closest("[data-undo]");
    if (u) { dismissed.delete(u.dataset.undo); saveDismissed(); render(); $("toast").hidden = true; }
  });
  $("restore").addEventListener("click", e => {
    if (e.target.closest("#restoreBtn")) { dismissed.clear(); saveDismissed(); render(); }
  });

  const hookById = id => (hooksData.hooks || []).find(h => h.id === id) || (hooksData.fallback && hooksData.fallback.id === id ? hooksData.fallback : null);
  function onHookClick(e) {
    const c = e.target.closest("[data-hookcta]");
    if (c) {
      const h = hookById(c.dataset.hookcta);
      if (h) { hookView = h; render(); $("hookview").scrollIntoView({ block: "start" }); }
      return true;
    }
    const x = e.target.closest("[data-hookx]");
    if (x) {
      hookDismissed.add(x.dataset.hookx); store("hookDismissed", [...hookDismissed]); render();
      toast("Note hidden. You can bring it back in <strong>Settings</strong>.");
      return true;
    }
    if (e.target.closest("[data-hookback]")) { hookView = null; render(); return true; }
    return false;
  }
  $("hooks").addEventListener("click", onHookClick);
  $("hookview").addEventListener("click", onHookClick);

  // ---------- settings ----------
  const dlg = $("settings"), form = $("setForm");
  const toDateInput = mmdd => `${new Date().getFullYear()}-${mmdd}`;
  function fillSettings() {
    const s = S.settingsWithDefaults(settings);
    form.calendar.value = s.calendar;
    for (const k of ["springStart", "springBreak", "springFinals", "fallStart", "fallFinals"]) form[k].value = toDateInput(s[k]);
    const sel = form.census;
    if (![...sel.options].some(o => +o.value === s.census)) sel.add(new Option(String(s.census)));
    sel.value = String(s.census);
    form.world.checked = s.world;
    const q = s.calendar === "quarter";
    $("lblSpring").textContent = q ? "Winter quarter starts" : "Spring term starts";
    $("lblBreak").textContent = q ? "Break between winter and spring quarters" : "Spring break";
    $("lblSpringFinals").textContent = q ? "Spring quarter finals begin" : "Spring finals begin";
    $("lblFall").textContent = q ? "Fall quarter starts" : "Fall term starts";
  }
  function readSettings(changedCalendar) {
    if (changedCalendar) settings = { calendar: form.calendar.value, world: form.world.checked };
    else {
      const next = { calendar: form.calendar.value, census: +form.census.value, world: form.world.checked };
      for (const k of ["springStart", "springBreak", "springFinals", "fallStart", "fallFinals"]) {
        const m = /^\d{4}-(\d{2}-\d{2})$/.exec(form[k].value);
        if (m) next[k] = m[1];
      }
      settings = next;
    }
    store("settings", settings);
    fillSettings();
    render();
  }
  $("gear").addEventListener("click", () => {
    if (!S) return;
    fillSettings();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  });
  form.addEventListener("change", e => readSettings(e.target.name === "calendar"));
  $("setReset").addEventListener("click", () => { settings = {}; store("settings", settings); fillSettings(); render(); toast("Settings reset."); });
  $("setRestore").addEventListener("click", () => {
    hookDismissed.clear(); worldDismissed.clear(); store("hookDismissed", []); store("worldDismissed", []); render();
    toast("Hidden notes are back.");
  });
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

  // ---------- embed ----------
  // Builds a self-contained copy of a story (image, summary, "Why it matters", link to the article and back
  // to this site) for pasting into Canvas, Blackboard, email, other sites or plain text. Inline styles only,
  // since course sites and email strip style sheets. Accessible: a real heading at the level the instructor
  // picks, a decorative image (alt=""), descriptive underlined links, high-contrast text, lang="en".
  const SITE_NAME = "AI in higher education";
  const embDlg = $("embedDlg"), embForm = $("embForm");
  let embItem = null, embOpener = null;
  const absUrl = u => new URL(u, location.href).href;
  function embedParts(i) {
    const src = sourceOf(i), im = imageOf(i, src);
    return {
      title: plain(i.title), url: safeUrl(i.url), publisher: i.original ? SITE_NAME : src.name, date: fmt(i.date),
      original: !!i.original, byline: i.byline || "",
      img: im ? { src: absUrl(im.src), credit: im.credit } : null,
      summary: i.summary || "", why: i.whyItMatters || "", back: storyUrl(i.id),
    };
  }
  const HOW = {
    canvas: "In Canvas, edit the page, announcement or discussion, open the <strong>HTML Editor</strong> (the &lt;/&gt; button under the editor), and paste the code where you want the story. Or use <strong>Copy formatted</strong> and paste straight into the editor.",
    blackboard: "In Blackboard, open the editor's <strong>HTML / source code</strong> view (the &lt;&gt; button) and paste the code. If your editor has no HTML view, use <strong>Copy formatted</strong> and paste normally.",
    email: "Choose <strong>Copy formatted</strong>, then paste into a new message in Gmail, Outlook or Apple Mail. The image and links come with it.",
    web: "Paste the code into your site's HTML or code view, for example the HTML view of the Moodle or D2L Brightspace editor, or a custom HTML block.",
    text: "For places that don't accept formatting, such as some discussion boards or chat. The links are written out in full.",
  };
  function embedHTML(p, o) {
    const h = Math.min(6, Math.max(2, +o.level || 3)), h2 = Math.min(6, h + 1);
    const font = "font-family:Arial,Helvetica,sans-serif;";
    const link = "color:#0b57d0;text-decoration:underline;";
    const body = [
      p.img && o.image ? `<img src="${esc(p.img.src)}" width="${o.email ? 564 : 606}" alt="" style="display:block;width:100%;max-width:${o.email ? 564 : 606}px;height:auto;border:0;border-radius:8px;">
<p style="margin:6px 0 14px;${font}font-size:12px;line-height:1.4;color:#555b63;">${esc(p.img.credit)}</p>` : "",
      `<h${h} style="margin:0 0 6px;${font}font-size:20px;line-height:1.3;color:#111111;">${esc(p.title)}</h${h}>`,
      `<p style="margin:0 0 12px;${font}font-size:14px;line-height:1.4;color:#4a5059;">${p.original && p.byline ? `By ${esc(p.byline)} · ${esc(SITE_NAME)}` : esc(p.publisher)} · ${esc(p.date)}</p>`,
      p.summary && o.summary ? `<p style="margin:0 0 12px;${font}font-size:16px;line-height:1.5;color:#111111;">${rich(p.summary)}</p>` : "",
      p.why ? `<h${h2} style="margin:0 0 4px;${font}font-size:16px;line-height:1.4;color:#111111;">Why it matters</h${h2}>
<p style="margin:0 0 14px;${font}font-size:16px;line-height:1.5;color:#111111;">${rich(p.why)}</p>` : "",
      p.original
        ? `<p style="margin:0;${font}font-size:16px;line-height:1.6;"><a href="${esc(p.url)}" style="${link}font-weight:bold;">Read the full article on ${esc(SITE_NAME)}</a></p>`
        : `<p style="margin:0;${font}font-size:16px;line-height:1.6;">${p.url ? `<a href="${esc(p.url)}" style="${link}font-weight:bold;">Read the full story at ${esc(p.publisher)}</a><br>` : ""}<a href="${esc(p.back)}" style="${link}">See this story on ${esc(SITE_NAME)}</a></p>`,
    ].filter(Boolean).join("\n");
    if (o.email) {
      return `<table role="presentation" lang="en" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;border:1px solid #d9d9d6;border-radius:12px;border-collapse:separate;background:#ffffff;">
<tr><td style="padding:16px 18px;">
${body}
</td></tr>
</table>`;
    }
    return `<div lang="en" style="max-width:640px;box-sizing:border-box;border:1px solid #d9d9d6;border-radius:12px;padding:16px 18px;background:#ffffff;color:#111111;">
${body}
</div>`;
  }
  function embedText(p, o) {
    return [
      p.title, `${p.publisher} · ${p.date}`, "",
      p.summary && o.summary ? plain(p.summary) + "\n" : "",
      p.why ? `Why it matters: ${plain(p.why)}\n` : "",
      p.original ? `Read the full article on ${SITE_NAME}: ${p.url}` : p.url ? `Read the full story at ${p.publisher}: ${p.url}` : "",
      p.original ? "" : `See this story on ${SITE_NAME}: ${p.back}`,
    ].filter(x => x !== "").join("\n");
  }
  function embedOptions() {
    const f = embForm.elements;
    return { target: f.target.value, image: f.image.checked, summary: f.summary.checked, level: f.level.value };
  }
  function updateEmbed() {
    if (!embItem) return;
    const o = embedOptions(), p = embedParts(embItem), isText = o.target === "text";
    o.email = o.target === "email";
    const code = isText ? embedText(p, o) : embedHTML(p, o);
    $("embCode").value = code;
    $("embCodeLabel").textContent = isText ? "Text to copy" : "Embed code";
    $("embHow").innerHTML = HOW[o.target];
    embForm.elements.image.disabled = isText || !p.img;
    embForm.querySelectorAll(".embhead").forEach(el => { el.hidden = isText; });
    const prev = isText ? `<pre style="white-space:pre-wrap;font:15px/1.5 Arial,sans-serif;margin:0">${esc(code)}</pre>` : code;
    $("embPreview").srcdoc = `<!doctype html><html lang="en"><body style="margin:12px;background:#f4f4f2">${prev}</body></html>`;
    const rich = $("embCopyRich"), plainBtn = $("embCopyCode");
    rich.hidden = isText;
    plainBtn.textContent = isText ? "Copy text" : "Copy code";
    // The button that matches the instructions comes first and gets the yellow style.
    rich.className = o.email ? "save" : "share"; plainBtn.className = o.email ? "share" : "save";
    rich.parentNode.insertBefore(o.email ? rich : plainBtn, rich.parentNode.firstChild);
    $("embStatus").textContent = "";
  }
  function openEmbed(id, opener) {
    embItem = findStory(id);
    if (!embItem) return;
    embOpener = opener;
    $("embStory").textContent = plain(embItem.title);
    updateEmbed();
    if (embDlg.showModal) embDlg.showModal(); else embDlg.setAttribute("open", "");
  }
  embForm.addEventListener("change", updateEmbed);
  embDlg.addEventListener("close", () => { if (embOpener && document.contains(embOpener)) embOpener.focus(); });
  embDlg.addEventListener("click", e => { if (e.target === embDlg) embDlg.close(); });
  async function copyEmbed(richCopy) {
    const st = $("embStatus"), code = $("embCode").value;
    try {
      if (richCopy && window.ClipboardItem) {
        const p = embedParts(embItem), text = embedText(p, embedOptions());
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([code], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        })]);
      } else if (richCopy) {
        throw new Error("no rich clipboard");
      } else {
        await navigator.clipboard.writeText(code);
      }
      st.textContent = richCopy ? "Copied with formatting. Paste it where you want the story." : "Copied. Paste it where you want the story.";
    } catch (err) {
      $("embCode").focus(); $("embCode").select();
      st.textContent = richCopy ? "Your browser can't copy formatting here. Use Copy code instead." : "Press Ctrl+C (or ⌘C) to copy the selected code.";
    }
  }
  $("embCopyCode").addEventListener("click", () => copyEmbed(false));
  $("embCopyRich").addEventListener("click", () => copyEmbed(true));

  // ---------- share ----------
  // Links point back to this site (whatever domain it's on) and open the shared story.
  const storyUrl = id => {
    const a = articles.find(x => x.id === id);
    return a ? a.url : `${location.origin}${location.pathname}#story-${encodeURIComponent(id)}`;
  };
  const menu = $("sharemenu");
  let menuFor = null;
  function closeShare() { menu.hidden = true; if (menuFor) menuFor.setAttribute("aria-expanded", "false"); menuFor = null; }
  function openShare(btn) {
    if (menuFor === btn) { closeShare(); return; }
    const i = findStory(btn.dataset.share);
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
  // A link to a story that has left the feed opens its archived copy (data/stories/<id>.json);
  // a story merged into another opens the one that was kept.
  async function fetchArchived(id, hops = 0) {
    if (!/^[a-z0-9][a-z0-9-]{0,150}$/.test(id) || hops > 3) return null;
    const live = items.find(i => i.id === id);
    if (live) return { live };
    try {
      const r = await fetch(`data/stories/${id}.json`, { cache: "no-cache" });
      if (!r.ok) return null;
      const st = await r.json();
      if (st && st.mergedInto) return fetchArchived(st.mergedInto, hops + 1);
      return st && st.title ? { archived: st } : null;
    } catch (e) { return null; }
  }
  async function showLinkedStory() {
    const m = /^#story-(.+)$/.exec(location.hash);
    if (!m || !items.length) { if (archivedStory && !m) { archivedStory = null; render(); } return; }
    let id = decodeURIComponent(m[1]);
    if (!items.some(i => i.id === id)) {
      const found = await fetchArchived(id);
      if (!found) { toast("That story is no longer available. Here are the latest stories."); return; }
      if (found.archived) {
        archivedStory = found.archived;
        filter = "all"; query = ""; hookView = null; $("q").value = "";
        render();
        const el = document.getElementById(`story-${archivedStory.id}`);
        if (el) el.scrollIntoView({ block: "start" });
        return;
      }
      id = found.live.id;
    }
    archivedStory = null;
    if (dismissed.delete(id)) saveDismissed();
    filter = "all"; query = ""; hookView = null; $("q").value = "";
    render();
    const el = document.getElementById(`story-${id}`);
    if (el) {
      el.classList.add("hl");
      el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      setTimeout(() => el.classList.remove("hl"), 4000);
    }
  }
  addEventListener("hashchange", showLinkedStory);

  let lastLoad = 0, linkedShown = false, articles = [];
  // Our own articles (data/articles.json, built by scripts/build-site.mjs) become cards in their first category.
  function fromArticle(a) {
    const cats = (a.categories && a.categories.length ? a.categories : [a.category]).filter(Boolean);
    const first = cats[0] || "policy";
    return {
      id: a.id, original: true, title: a.title, summary: a.summary || "", byline: a.byline || "",
      date: a.date, updated: a.updated || "", url: new URL(a.url, location.href).href, source: SITE_NAME,
      freeEdu: first === "free", category: first === "free" ? (cats.find(c => c !== "free") || "tools") : first,
      image: a.image || "", imageAlt: a.imageAlt || "", imageCredit: a.imageCredit || "",
      addedAt: Date.parse(a.date + "T12:00:00Z") || 0,
    };
  }
  function load() {
    lastLoad = Date.now();
    const side = u => fetch(u, { cache: "no-cache" }).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    const extras = Promise.all([side("data/sources.json"), side("data/thumbs.json"), side("data/illustrations.json"), side("data/articles.json")]);
    return fetch("data/news.json", { cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(data => extras.then(([sv, tv, iv, av]) => {
        articles = Array.isArray(av) ? av.filter(a => a && a.title && a.url).map(fromArticle) : [];
        sources = sv && typeof sv === "object" ? sv : {};
        thumbs = tv && typeof tv === "object" ? tv : {};
        illustrations = {};
        if (iv && typeof iv === "object") for (const [k, v] of Object.entries(iv)) if (Array.isArray(v)) illustrations[k] = v.filter(x => x && x.file && x.base);
        return data;
      }))
      .then(data => {
        items = [...articles, ...(data.items || []).filter(i => i && i.title)];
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

  function loadSeasonal() {
    const get = u => fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
    return Promise.all([get("data/seasonal-hooks.json"), get("data/world-events.json")]).then(([h, w]) => {
      if (h && Array.isArray(h.hooks)) hooksData = h;
      if (w && Array.isArray(w.events)) eventsData = w.events;
      render();
    });
  }

  render();
  load();
  if (S) loadSeasonal();
  // Keep "2 hours ago" labels current, and fetch the latest stories when a reader
  // comes back to a tab that has been open for a while.
  setInterval(() => { if (items.length && !document.hidden) { setMeta(); render(); } }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastLoad > 30 * 60000) load();
  });
})();
