"""Decide which article images are strong enough for the wide (two-column) card.

Runs on GitHub after thumbnails.py. For each saved article image in assets/thumbs/ it records in
data/thumbs.json:  "wide": true/false, and "wideWhy" (the reasons when false).
An image is turned down for the wide card if ANY of these is true:
  1. Too much text: more than 5 readable words, not counting a publisher logo, watermark or
     credit in the bottom-left corner. In a photo, only large words count (headline-size text laid
     over the photo); signs, posters and banners that are part of the scene don't. In a graphic
     (an ad, screenshot or banner), every word counts.
  2. Solid background: about half or more of the image is one flat color with no photo detail.
Images from a publisher listed in data/trusted-sources.json skip both checks and are always eligible
("wideTrusted": true). Turned-down images still show on regular cards. Stories with no article image (illustrations)
never get the wide card. To overrule the checks for one story, add "wideHand": true or false to
its entry in data/thumbs.json; the checks never change that.
Always exits 0 so the headline run never fails because of it.
"""
import json
import os
import re
import shutil
import sys

ROOT = os.environ.get("FAVICON_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "assets", "thumbs")
THUMBS = os.path.join(ROOT, "data", "thumbs.json")
NEWS = os.path.join(ROOT, "data", "news.json")
TRUSTED = os.path.join(ROOT, "data", "trusted-sources.json")
VERSION = 2            # bump to re-check every image after changing the rules
MAX_WORDS = 5
FLAT_SHARE = 0.45      # "about half"
PHOTO_SHARE = 0.22     # at or above: a photo (our graphics measure 0.09-0.19, photos 0.26-0.70)
BIG_WORD = 0.05        # in a photo, a word counts only if its letters are at least 5% of the image height
CORNER = (0.45, 0.72)
# Two-letter words that count; other two-letter "words" are usually misreads of photo detail.
SHORT = {"an", "to", "of", "in", "on", "at", "by", "is", "it", "we", "ai", "or", "us", "my", "be", "do", "no", "up", "so", "if", "as", "he", "me", "go", "ok"}  # bottom-left corner ignored for text: left 45% of the width, below 72% of the height


def words_in(img):
    """Readable words outside the bottom-left corner, using Tesseract."""
    import pytesseract
    from PIL import ImageOps
    w, h = img.size
    big = img.resize((w * 2, h * 2))
    found = {}
    # Two passes: dark text on light and light text on dark.
    for im in (big.convert("L"), ImageOps.invert(big.convert("L"))):
        for psm in (11, 3):
            d = pytesseract.image_to_data(im, config=f"--psm {psm}", output_type=pytesseract.Output.DICT)
            for i, t in enumerate(d["text"]):
                t = t.strip()
                try:
                    conf = float(d["conf"][i])
                except ValueError:
                    continue
                letters = re.sub(r"[^A-Za-z0-9]", "", t)
                if conf < 70 or len(letters) < 2 or not re.search(r"[A-Za-z]", letters):
                    continue
                if len(letters) == 2 and letters.lower() not in SHORT:
                    continue
                if len(letters) < len(t) * 0.6:
                    continue  # mostly symbols: texture, not a word
                cx = (d["left"][i] + d["width"][i] / 2) / (w * 2)
                cy = (d["top"][i] + d["height"][i] / 2) / (h * 2)
                if cx < CORNER[0] and cy > CORNER[1]:
                    continue  # logo, watermark or credit in the bottom-left corner
                key = (round(cx * 20), round(cy * 20))  # the same word found twice counts once
                size = d["height"][i] / (h * 2)
                if key not in found or size > found[key][1]:
                    found[key] = (letters.lower(), size)
    return list(found.values())  # [(word, height as a share of the image height)]


def photo_share(img):
    """How photo-like the image is: share of small areas with natural, soft texture.
    Graphics are mostly flat color, smooth gradients or sharp-edged text and shapes."""
    from PIL import ImageStat
    small = img.convert("L").resize((240, 126))
    n = t = 0
    for y in range(0, 126 - 5, 6):
        for x in range(0, 240, 6):
            sd = ImageStat.Stat(small.crop((x, y, x + 6, y + 6))).stddev[0]
            n += 1
            if 4 <= sd <= 28:
                t += 1
    return t / n


def flat_share(img):
    """Share of the image covered by one flat color (blocks with almost no variation)."""
    from PIL import ImageStat
    small = img.resize((240, 126))
    bw, bh = 6, 6
    blocks, flat = 0, []
    for y in range(0, 126 - bh + 1, bh):
        for x in range(0, 240, bw):
            st = ImageStat.Stat(small.crop((x, y, x + bw, y + bh)))
            blocks += 1
            if max(st.stddev) < 5:
                flat.append(tuple(st.mean))
    if not flat:
        return 0.0
    best = 0
    # The most common flat color, allowing a little tolerance.
    buckets = {}
    for m in flat:
        k = tuple(round(c / 16) for c in m)
        buckets.setdefault(k, []).append(m)
    for ms in sorted(buckets.values(), key=len, reverse=True)[:3]:
        ref = [sum(c) / len(ms) for c in zip(*ms)]
        n = sum(1 for m in flat if max(abs(a - b) for a, b in zip(m, ref)) <= 10)
        best = max(best, n)
    return best / blocks


def judge(path):
    from PIL import Image
    img = Image.open(path).convert("RGB")
    why = []
    share = flat_share(img)
    if share >= FLAT_SHARE:
        why.append(f"solid background ({round(share * 100)}% one flat color)")
    photo = photo_share(img) >= PHOTO_SHARE
    words = [w for w, size in words_in(img) if not photo or size >= BIG_WORD]
    if len(words) > MAX_WORDS:
        why.append(f"too much text ({len(words)} words{' over the photo' if photo else ''})")
    return not why, why, words, share


def host_of(u):
    from urllib.parse import urlparse
    try:
        return (urlparse(u).hostname or "").lower().removeprefix("www.")
    except Exception:
        return ""


def trusted_matcher():
    """A function telling whether a story comes from a trusted publisher."""
    try:
        with open(TRUSTED, encoding="utf-8") as f:
            lst = json.load(f).get("sources", [])
    except Exception:
        lst = []
    names = {x.get("name", "").strip().lower() for x in lst if x.get("name")}
    doms = [d.lower().removeprefix("www.") for x in lst for d in x.get("domains", [])]
    try:
        with open(TRUSTED, encoding="utf-8") as f:
            suffixes = [x.lower() for x in json.load(f).get("academicSuffixes", [])]
    except Exception:
        suffixes = []
    def ok(item):
        name = re.split(r"\s*\(via ", item.get("source") or "")[0].strip().lower()
        if name in names:
            return True
        for u in (item.get("url"), item.get("sourceUrl")):
            h = host_of(u or "")
            if h and any(h == d or h.endswith("." + d) for d in doms):
                return True
            if h and any(h.endswith(x) for x in suffixes):
                return True  # a university or college site
        return False
    return ok


def mark_trusted(thumbs):
    """Set wideTrusted on every article image from a trusted publisher (cheap, every run)."""
    try:
        with open(NEWS, encoding="utf-8") as f:
            items = {i.get("id"): i for i in json.load(f).get("items", [])}
    except Exception:
        return 0
    ok = trusted_matcher()
    n = 0
    for sid, e in thumbs.items():
        if not (e or {}).get("file"):
            continue
        t = bool(sid in items and ok(items[sid]))
        if e.get("wideTrusted", False) != t:
            n += 1
        if t:
            e["wideTrusted"] = True
        else:
            e.pop("wideTrusted", None)
    return n


def main():
    with open(THUMBS, encoding="utf-8") as f:
        thumbs = json.load(f)
    changed = mark_trusted(thumbs)
    if not shutil.which("tesseract"):
        print("widecheck: Tesseract is not installed; image checks skipped (only trusted publishers' images can be wide)")
        thumbs_checked = False
    else:
        thumbs_checked = True
    for sid, e in (thumbs.items() if thumbs_checked else []):
        fn = (e or {}).get("file")
        if not fn or not os.path.exists(os.path.join(DIR, fn)):
            continue
        if e.get("wideChecked") == f"{fn}:{VERSION}":
            continue
        ok, why, _, _ = judge(os.path.join(DIR, fn))
        e["wide"] = ok
        if why:
            e["wideWhy"] = why
        else:
            e.pop("wideWhy", None)
        e["wideChecked"] = f"{fn}:{VERSION}"
        changed += 1
    if changed:
        with open(THUMBS, "w", encoding="utf-8") as f:
            json.dump(dict(sorted(thumbs.items())), f, indent=1, ensure_ascii=False)
            f.write("\n")
    ok = sum(1 for e in thumbs.values() if e.get("file") and (e.get("wideHand") if "wideHand" in e else (e.get("wideTrusted") or e.get("wide"))))
    print(f"widecheck: {changed} checked; {ok} images can be wide")


if __name__ == "__main__":
    if len(sys.argv) > 1:  # test mode: python widecheck.py image.webp ...
        for p in sys.argv[1:]:
            ok, why, words, share = judge(p)
            print(f"{'WIDE ' if ok else 'NO   '} flat {share:.2f}  words {len(words)} {words[:12]}  {os.path.basename(p)} {why}")
        sys.exit(0)
    try:
        main()
    except Exception as ex:
        print("widecheck: skipped,", ex)
