#!/usr/bin/env python3
"""Collect source favicons for collegeainews.

    python scripts/favicons.py

Safe to run every day. For each source domain in data/news.json it:
  - keeps any file already in assets/favicons/ named for the domain (hand-added files win);
  - fetches a favicon only for new domains, and for "fallback" domains last checked
    7+ days ago (a silent weekly retry);
  - looks on the homepage for <link rel="apple-touch-icon">, then <link rel="icon">
    (largest size first), then /favicon.ico;
  - converts ICO, PNG, SVG (and other image types) to a 32x32 PNG with transparency;
  - saves assets/favicons/<domain>.png and records it in data/sources.json.

Any failure (blocked, missing, broken, timeout) is silent: the domain is recorded as
"favicon": "fallback" and the site shows its own favicon.svg. The script always exits 0.

Needs Pillow (pip install pillow). SVG icons also need cairosvg; without it they are skipped.
"""
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html.parser import HTMLParser

ROOT = os.environ.get("FAVICON_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NEWS = os.path.join(ROOT, "data", "news.json")
SOURCES = os.path.join(ROOT, "data", "sources.json")
ICONS = os.path.join(ROOT, "assets", "favicons")
SKIP = {"news.google.com", "collegeainews.netlify.app"}
RETRY_DAYS = 7
SIZE = 32
TIMEOUT = 10
MAX_BYTES = 1_500_000
UA = "Mozilla/5.0 (compatible; collegeainews-favicons/1.0; +https://collegeainews.netlify.app)"
# For tests only: a JSON map of domain -> origin (e.g. a local server) replaces "https://<domain>".
TEST_ORIGINS = json.loads(os.environ.get("FAVICON_TEST_ORIGINS") or "{}")


def domain_of(url):
    try:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def story_domain(item):
    """Same rule as app.js: the publisher's address if we have it, else the story link."""
    d = domain_of(item.get("sourceUrl") or "")
    if d:
        return d
    d = domain_of(item.get("url") or "")
    return "" if d in SKIP else d


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        data = r.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("too large")
        return r.geturl(), r.headers.get("Content-Type", ""), data


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == "link":
            a = {k.lower(): (v or "") for k, v in attrs}
            if a.get("href"):
                self.links.append(a)


def biggest(sizes):
    best = 0
    for s in sizes.lower().split():
        if s == "any":
            return 10_000  # scalable (SVG)
        m = re.match(r"(\d+)x(\d+)", s)
        if m:
            best = max(best, int(m.group(1)))
    return best


def candidates(base, html):
    p = Links()
    try:
        p.feed(html)
    except Exception:
        pass
    apple, icon = [], []
    for a in p.links:
        rel = a.get("rel", "").lower().split()
        url = urllib.parse.urljoin(base, a["href"].strip())
        size = biggest(a.get("sizes", ""))
        if any(r.startswith("apple-touch-icon") for r in rel):
            apple.append((size, url))
        elif "icon" in rel and "mask-icon" not in rel:
            icon.append((size, url))
    apple.sort(key=lambda x: -x[0])
    icon.sort(key=lambda x: -x[0])
    return [u for _, u in apple] + [u for _, u in icon]


def to_png(data, ctype):
    from PIL import Image
    img = None
    head = data[:600].lstrip().lower()
    if "svg" in ctype or head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in data[:2000].lower()):
        import cairosvg  # optional; ImportError means "skip this candidate"
        data = cairosvg.svg2png(bytestring=data, output_width=SIZE * 4, output_height=SIZE * 4)
    img = Image.open(io.BytesIO(data))
    img.load()  # ICO: Pillow loads the largest size it holds
    if img.width < 8 or img.height < 8:
        raise ValueError("too small")
    img = img.convert("RGBA")
    scale = min(SIZE / img.width, SIZE / img.height)  # fit, never crop or stretch
    w, h = max(1, round(img.width * scale)), max(1, round(img.height * scale))
    img = img.resize((w, h), Image.LANCZOS)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(img, ((SIZE - w) // 2, (SIZE - h) // 2))
    if out.getchannel("A").getextrema()[1] == 0:
        raise ValueError("empty image")
    buf = io.BytesIO()
    out.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def fetch_icon(domain):
    """Return PNG bytes, or None. Never raises."""
    home = TEST_ORIGINS.get(domain, f"https://{domain}") + "/"
    urls = []
    try:
        final, _, html = get(home)
        urls = candidates(final, html.decode("utf-8", "replace"))
        home = final
    except Exception:
        pass
    urls.append(urllib.parse.urljoin(home, "/favicon.ico"))
    seen = set()
    for u in urls:
        if u in seen or not u.startswith(("http://", "https://")):
            continue
        seen.add(u)
        try:
            _, ctype, data = get(u)
            return to_png(data, ctype.lower())
        except Exception:
            continue
    return None


def existing_file(domain):
    """A file already in assets/favicons for this domain (hand-added or fetched earlier)."""
    try:
        for name in sorted(os.listdir(ICONS)):
            stem, ext = os.path.splitext(name)
            if stem == domain and ext.lower() in (".png", ".svg", ".ico", ".jpg", ".jpeg", ".gif", ".webp"):
                return name
    except FileNotFoundError:
        pass
    return None


def main():
    os.makedirs(ICONS, exist_ok=True)
    with open(NEWS, encoding="utf-8") as f:
        items = json.load(f).get("items", [])
    try:
        with open(SOURCES, encoding="utf-8") as f:
            sources = json.load(f)
    except Exception:
        sources = {}

    names = {}
    for it in items:
        d = story_domain(it)
        if d and d not in names:
            names[d] = (it.get("source") or d).strip()

    today = date.today()
    todo = []
    for d, name in names.items():
        entry = sources.get(d) or {"name": name}
        entry.setdefault("name", name)
        sources[d] = entry
        f = existing_file(d)
        if f:  # a file is there: use it, never replace it
            entry["favicon"] = f
            continue
        if entry.get("favicon") == "fallback":
            try:
                last = date.fromisoformat(entry.get("checkedAt", "2000-01-01"))
            except ValueError:
                last = date(2000, 1, 1)
            if today - last < timedelta(days=RETRY_DAYS):
                continue
        todo.append(d)

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = dict(zip(todo, pool.map(fetch_icon, todo)))

    added = 0
    for d, png in results.items():
        entry = sources[d]
        if png:
            fname = f"{d}.png"
            with open(os.path.join(ICONS, fname), "wb") as f:
                f.write(png)
            entry["favicon"] = fname
            entry.pop("checkedAt", None)
            added += 1
        else:
            entry["favicon"] = "fallback"
            entry["checkedAt"] = today.isoformat()

    with open(SOURCES, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(sources.items())), f, indent=1, ensure_ascii=False)
        f.write("\n")
    fallback = sum(1 for e in sources.values() if e.get("favicon") == "fallback")
    print(f"favicons: {len(sources)} sources, {added} new, {fallback} using the site icon")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass  # never fail the run
    sys.exit(0)
