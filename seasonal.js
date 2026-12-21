// Seasonal hooks and world events: pure date logic, no page code.
// Loaded by the page (window.Seasonal) and by Node tests (module.exports).
(function (root) {
  const DAY = 864e5;

  // Default academic calendars (month-day). Readers can change these in Settings.
  const PRESETS = {
    semester: { springStart: "01-15", springBreak: "03-15", springFinals: "05-05", fallStart: "08-22", fallFinals: "12-08", census: 45 },
    // Quarter schools: "spring" fields stand for winter quarter, "fall" for fall quarter.
    quarter: { springStart: "01-06", springBreak: "03-23", springFinals: "06-08", fallStart: "09-24", fallFinals: "12-09", census: 10 }
  };

  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parseYMD = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  const md = (y, s) => { const m = /^(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(y, m[1] - 1, +m[2]) : null; };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  // Thanksgiving: fourth Thursday of November.
  function thanksgiving(y) {
    const first = new Date(y, 10, 1);
    const offset = (4 - first.getDay() + 7) % 7;
    return new Date(y, 10, 1 + offset + 21);
  }

  function settingsWithDefaults(s) {
    const cal = s && s.calendar === "quarter" ? "quarter" : "semester";
    const base = PRESETS[cal];
    const out = { calendar: cal, world: true };
    for (const k of Object.keys(base)) out[k] = (s && s[k] != null && s[k] !== "") ? s[k] : base[k];
    out.census = Math.max(1, Math.min(120, parseInt(out.census, 10) || base.census));
    if (s && s.world === false) out.world = false;
    return out;
  }

  function anchors(y, s) {
    const a = {
      springStart: md(y, s.springStart), springBreak: md(y, s.springBreak), springFinals: md(y, s.springFinals),
      fallStart: md(y, s.fallStart), fallFinals: md(y, s.fallFinals), fallBreak: thanksgiving(y)
    };
    // "45th day" counts the first day of term as day 1.
    a.springCensus = a.springStart && addDays(a.springStart, s.census - 1);
    a.fallCensus = a.fallStart && addDays(a.fallStart, s.census - 1);
    return a;
  }

  // Returns {start, end} of the window occurrence that contains `today`, or null.
  function windowHit(w, today, s) {
    const y = today.getFullYear();
    for (const yy of [y - 1, y, y + 1]) {
      let start, end;
      if (w.type === "fixed") {
        start = md(yy, w.start); end = md(yy, w.end);
        if (!start || !end) continue;
        if (end < start) end = md(yy + 1, w.end); // wraps past New Year
      } else if (w.type === "relative") {
        const a = anchors(yy, s)[w.anchor];
        if (!a) continue;
        start = addDays(a, w.startOffsetDays || 0); end = addDays(a, w.endOffsetDays || 0);
      } else continue;
      if (today >= start && today <= end) return { start, end };
    }
    return null;
  }

  // Active hooks for a day, best first: lower priority number, then the more specific (shorter) window.
  function activeHooks(hooks, today, settings, dismissed) {
    const s = settingsWithDefaults(settings);
    const t = dayOnly(today);
    const out = [];
    for (const h of hooks || []) {
      let best = null;
      for (const w of h.windows || []) {
        const hit = windowHit(w, t, s);
        if (hit && (!best || hit.end - hit.start < best.end - best.start)) best = hit;
      }
      if (!best) continue;
      const key = `${h.id}@${ymd(best.start)}`;
      if (dismissed && dismissed.has(key)) continue;
      out.push({ hook: h, key, start: best.start, end: best.end, span: Math.round((best.end - best.start) / DAY) });
    }
    return out.sort((a, b) => (a.hook.priority || 9) - (b.hook.priority || 9) || a.span - b.span);
  }

  // One world event at a time: from showFrom (default 6 days before) through the day after it ends.
  function activeEvent(events, today, dismissed) {
    const t = dayOnly(today);
    const live = (events || []).filter(e => {
      const start = parseYMD(e.start), end = parseYMD(e.end || e.start);
      if (!start || !end) return false;
      const from = parseYMD(e.showFrom) || addDays(start, -6);
      return t >= from && t <= addDays(end, 1) && !(dismissed && dismissed.has(e.id));
    });
    return live.sort((a, b) => (a.priority || 9) - (b.priority || 9) || String(a.end).localeCompare(String(b.end)))[0] || null;
  }

  // Does a story fit a hook? Explicit tags first, then keywords in its text.
  function matches(item, hook) {
    if (!item || !hook) return false;
    const tags = item.tags || [];
    if ((hook.boostTags || []).some(t => tags.includes(t))) return true;
    const text = [item.title, item.summary, item.whyItMatters, item.offer, ...(item.tools || [])].join(" ").toLowerCase();
    return (hook.keywords || []).some(k => {
      const re = new RegExp(`(^|[^a-z])${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
      return re.test(text);
    });
  }

  const api = { PRESETS, settingsWithDefaults, anchors, thanksgiving, activeHooks, activeEvent, matches, ymd, parseYMD };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Seasonal = api;
})(typeof window !== "undefined" ? window : globalThis);
