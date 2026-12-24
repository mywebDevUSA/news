#!/usr/bin/env python3
"""Collect article images (og:image) for stories in every topic (Campus AI tools, Research, Policy, Careers).

    python scripts/thumbnails.py

Safe to run every day, and never fails the run. For each story in data/news.json
with a direct article link (not a Google News link) it:
  - keeps any file already in assets/thumbs/ for the story (hand-added files win);
  - reads the article's og:image (or twitter:image) and checks it is a real photo:
    big enough, landscape, not a logo or a site-wide default image;
  - saves a 750x393 WebP (about 50 KB or less) as assets/thumbs/<story-id>.webp and
    records it in data/thumbs.json, with the publisher's name for the "Image:" credit.

A story with no good image is retried on up to 3 days, then left alone; its card shows
one of the interview illustrations instead. To block an image, set "reject": true on its
entry in data/thumbs.json (and delete the file). Entries and files for stories that are
no longer in data/news.json are removed.

Images are fetched here, on GitHub, never by readers' browsers.
Needs Pillow (pip install pillow).
"""
import io
import json
import os
import re
import sys
import html
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from favicons import ROOT, get, domain_of  # same fetch rules and test hooks as the favicon script
import favicons
favicons.MAX_BYTES = 8_000_000  # article photos can be much larger than favicons

NEWS = os.path.join(ROOT, "data", "news.json")
THUMBS = os.path.join(ROOT, "data", "thumbs.json")
DIR = os.path.join(ROOT, "assets", "thumbs")
W, H = 750, 393
MAX_KB = 52
MAX_TRIES = 3
CATEGORIES = {"careers", "policy", "research", "tools"}
BAD_URL = re.compile(r"(logo|placeholder|default|fallback|blank|no[-_]?image|share[-_]?image|social[-_]?card)", re.I)
# For tests only: a JSON map of article URL -> URL to fetch instead.
TEST_PAGES = json.loads(os.environ.get("THUMB_TEST_PAGES") or "{}")


KEEP_DAYS = 365  # how long an image stays after its story leaves the feed


def file_id(story_id):
    return re.sub(r"[^a-z0-9-]+", "-", story_id.lower()).strip("-")[:90] or "story"


class Meta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = {}

    def handle_starttag(self, tag, attrs):
        if tag != "meta":
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        key = (a.get("property") or a.get("name") or "").lower().strip()
        if key in ("og:image", "og:image:secure_url", "og:image:url", "twitter:image", "twitter:image:src") and a.get("content"):
            self.found.setdefault(key, a["content"].strip())


def og_image(page_url):
    final, _, body = get(TEST_PAGES.get(page_url, page_url))
    text = body.decode("utf-8", "replace")
    head = text[: text.lower().find("</head>") + 7] if "</head>" in text.lower() else text[:300_000]
    p = Meta()
    try:
        p.feed(head)
    except Exception:
        pass
    for key in ("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"):
        if key in p.found:
            return urllib.parse.urljoin(final, html.unescape(p.found[key]))
    return None


def check_and_convert(data):
    """Return WebP bytes for a good photo, else raise."""
    from PIL import Image, ImageStat
    img = Image.open(io.BytesIO(data))
    img.load()
    if img.width < 500 or img.height < 260:
        raise ValueError("too small")
    ratio = img.width / img.height
    if not 1.3 <= ratio <= 2.4:
        raise ValueError("not landscape")
    img = img.convert("RGB")
    # Logos and flat graphics: little tonal variety and few distinct colors.
    small = img.resize((96, 50))
    if ImageStat.Stat(small.convert("L")).stddev[0] < 28 or len(small.getcolors(96 * 50) or []) < 600:
        raise ValueError("looks like a graphic, not a photo")
    # Center crop to the card shape, then resize.
    target = W / H
    if ratio > target:
        nw = round(img.height * target)
        x = (img.width - nw) // 2
        img = img.crop((x, 0, x + nw, img.height))
    else:
        nh = round(img.width / target)
        y = (img.height - nh) // 2
        img = img.crop((0, y, img.width, y + nh))
    img = img.resize((W, H), Image.LANCZOS)
    for q in (82, 76, 70, 64, 58):
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=q, method=6)
        if buf.tell() <= MAX_KB * 1024:
            break
    return buf.getvalue()


def fetch(item):
    """Return (image_url, webp_bytes or None, reason). Never raises."""
    try:
        url = og_image(item["url"])
    except Exception:
        return None, None, "page not reachable"
    if not url or not url.startswith(("http://", "https://")):
        return None, None, "no og:image"
    if BAD_URL.search(urllib.parse.urlparse(url).path):
        return url, None, "looks like a logo or default image"
    try:
        _, _, data = get(url)
        return url, check_and_convert(data), "ok"
    except Exception as e:
        return url, None, str(e)[:60] or "bad image"


def main():
    os.makedirs(DIR, exist_ok=True)
    with open(NEWS, encoding="utf-8") as f:
        items = json.load(f).get("items", [])
    try:
        with open(THUMBS, encoding="utf-8") as f:
            thumbs = json.load(f)
    except Exception:
        thumbs = {}

    live = {i["id"]: i for i in items if i.get("id")}
    # Stories that have left the feed: keep their image for KEEP_DAYS (embedded copies of the story in
    # course sites and emails still show it), then delete it.
    today_d = date.today()
    for sid in list(thumbs):
        if sid in live:
            (thumbs[sid] or {}).pop("goneSince", None)
            continue
        e = thumbs[sid] or {}
        fn = e.get("file")
        if not fn:
            del thumbs[sid]
            continue
        since = e.setdefault("goneSince", today_d.isoformat())
        try:
            old = (today_d - date.fromisoformat(since)).days > KEEP_DAYS
        except ValueError:
            old = False
        if old:
            if os.path.exists(os.path.join(DIR, fn)):
                os.remove(os.path.join(DIR, fn))
            del thumbs[sid]

    today = date.today().isoformat()
    todo = []
    for sid, it in live.items():
        if it.get("category") not in CATEGORIES:
            continue
        e = thumbs.get(sid) or {}
        fn = f"{file_id(sid)}.webp"
        if os.path.exists(os.path.join(DIR, fn)) and not e.get("reject"):
            e.update(file=fn)  # a file is there (hand-added or fetched earlier): keep it
            e.setdefault("credit", it.get("source") or "")
            thumbs[sid] = e
            continue
        if e.get("reject") or e.get("file"):
            continue
        if e.get("tries", 0) >= MAX_TRIES or e.get("checkedAt") == today:
            continue
        host = domain_of(it.get("url", ""))
        if not host or host == "news.google.com":
            continue  # no article address to read; the card uses an illustration
        todo.append(it)

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(fetch, todo))

    # The same image on several different stories is a site-wide default: reject it.
    users = {}
    for it, (u, _, _) in zip(todo, results):
        if u:
            users.setdefault(u, set()).add(it["id"])
    for sid, e in thumbs.items():
        if e.get("src"):
            users.setdefault(e["src"], set()).add(sid)

    added = 0
    for it, (url, webp, reason) in zip(todo, results):
        sid = it["id"]
        e = thumbs.get(sid) or {}
        if webp and len(users.get(url, ())) > 1:
            webp, reason = None, "same image as other stories"
        if webp:
            fn = f"{file_id(sid)}.webp"
            with open(os.path.join(DIR, fn), "wb") as f:
                f.write(webp)
            thumbs[sid] = {"file": fn, "src": url, "credit": it.get("source") or domain_of(it["url"])}
            added += 1
        else:
            e.update(file=None, tries=e.get("tries", 0) + 1, checkedAt=today, reason=reason)
            if url:
                e["src"] = url
            thumbs[sid] = e

    with open(THUMBS, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(thumbs.items())), f, indent=1, ensure_ascii=False)
        f.write("\n")
    have = sum(1 for e in thumbs.values() if e.get("file"))
    print(f"thumbnails: {have} stories with an article image, {added} new")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass  # never fail the run
    sys.exit(0)
