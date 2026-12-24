"""Ask the site owner which new publishers to trust, in batches of 20 stories.

Runs on GitHub after widecheck.py. A story becomes a candidate when its article image passes both
image checks (no more than 5 words of text, no solid background) but its publisher is not in
data/trusted-sources.json and hasn't been decided yet. Candidates collect in data/publisher-review.json.

When 20 candidates have collected and no review is open, this opens a GitHub issue listing their
publishers with a checkbox each, and mentions the owner so GitHub sends a notification email.
Tick the publishers to trust and close the issue. On the next run this script reads the closed issue:
ticked publishers are added to data/trusted-sources.json, unticked ones are recorded as "not trusted"
so they aren't asked about again.

Needs the GitHub CLI (gh) with GH_TOKEN set and the workflow allowed to write issues.
Always exits 0 so the headline run never fails because of it.
"""
import json
import os
import re
import subprocess
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import widecheck  # noqa: E402  (same folder; shares the trusted-publisher matching)

ROOT = widecheck.ROOT
NEWS, THUMBS, TRUSTED = widecheck.NEWS, widecheck.THUMBS, widecheck.TRUSTED
REVIEW = os.path.join(ROOT, "data", "publisher-review.json")
BATCH = 20
OWNER = os.environ.get("REVIEW_OWNER", "mywebDevUSA")
REPO = os.environ.get("GITHUB_REPOSITORY", "mywebDevUSA/news")
LABEL = "publisher review"


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")


def publisher_of(item):
    """(name, domain): the original publisher, without '(via ...)', and its web address."""
    name = re.split(r"\s*\(via ", item.get("source") or "")[0].strip() or "Unknown"
    dom = widecheck.host_of(item.get("sourceUrl") or "")
    if not dom:
        dom = widecheck.host_of(item.get("url") or "")
        if dom == "news.google.com":
            dom = ""
    return name, dom


def key_of(name, dom):
    return (dom or name).lower()


def gh(*args, input_text=None):
    r = subprocess.run(["gh", *args], capture_output=True, text=True, input=input_text, timeout=60)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or r.stdout.strip())
    return r.stdout


def read_decisions(review, trusted):
    """Apply closed review issues: ticked = trusted, unticked = not trusted."""
    changed = False
    for batch in review["sent"]:
        if batch.get("closed"):
            continue
        try:
            info = json.loads(gh("issue", "view", str(batch["issue"]), "-R", REPO, "--json", "state,body"))
        except Exception as ex:
            print(f"publisher review: couldn't read issue #{batch['issue']}: {ex}")
            continue
        if info.get("state") != "CLOSED":
            continue
        added = []
        for m in re.finditer(r"^- \[( |x|X)\] \*\*(.+?)\*\* \(`([^`]*)`\)", info.get("body", ""), re.M):
            ticked, name, dom = m.group(1).lower() == "x", m.group(2).strip(), m.group(3).strip()
            if dom == "no address":
                dom = ""
            review["decided"][key_of(name, dom)] = "trusted" if ticked else "not trusted"
            if ticked and not any(s.get("name", "").lower() == name.lower() for s in trusted["sources"]):
                trusted["sources"].append({"name": name, "domains": [dom] if dom else []})
                added.append(name)
        batch["closed"] = date.today().isoformat()
        changed = True
        print(f"publisher review: issue #{batch['issue']} closed; trusted now includes {added or 'no new publishers'}")
    return changed


def issue_body(pending):
    groups = {}
    for c in pending:
        groups.setdefault(key_of(c["publisher"], c["domain"]), []).append(c)
    lines = [
        f"@{OWNER} {len(pending)} stories now have article images that pass both wide-card image checks "
        "(no more than 5 words of text, no solid background), from publishers that aren't on the trusted list.",
        "",
        "**Tick each publisher you trust, then close this issue.** On the next headline run, ticked publishers are "
        "added to `data/trusted-sources.json`; unticked ones are recorded as not trusted and won't be asked about again. "
        "(Images from trusted publishers can get the wide card even when they fail the image checks.)",
        "",
    ]
    for g in sorted(groups.values(), key=lambda g: (-len(g), g[0]["publisher"].lower())):
        c = g[0]
        lines.append(f"- [ ] **{c['publisher']}** (`{c['domain'] or 'no address'}`): {len(g)} "
                     f"{'story' if len(g) == 1 else 'stories'}")
        for s in g[:3]:
            lines.append(f"  - [{s['title']}]({s['url']})")
    lines += ["", "_Opened automatically by `scripts/publisher_review.py`._"]
    return "\n".join(lines)


def main():
    news = load(NEWS, {}).get("items", [])
    thumbs = load(THUMBS, {})
    trusted = load(TRUSTED, {"sources": []})
    review = load(REVIEW, {})
    review.setdefault("_about", "Publishers waiting for the owner's review (scripts/publisher_review.py). "
                                "pending: candidate stories; sent: review issues; decided: the owner's answers.")
    review.setdefault("pending", [])
    review.setdefault("sent", [])
    review.setdefault("decided", {})

    has_gh = subprocess.run(["which", "gh"], capture_output=True).returncode == 0 and os.environ.get("GH_TOKEN")
    trusted_changed = read_decisions(review, trusted) if has_gh else False

    is_trusted = widecheck.trusted_matcher() if not trusted_changed else None
    if trusted_changed:
        save(TRUSTED, trusted)
        is_trusted = widecheck.trusted_matcher()

    seen = {c["id"] for c in review["pending"]} | {i for b in review["sent"] for i in b.get("ids", [])}
    # Drop pending stories whose publisher has since been trusted or decided.
    review["pending"] = [c for c in review["pending"]
                         if key_of(c["publisher"], c["domain"]) not in review["decided"]
                         and not is_trusted({"source": c["publisher"], "url": c["url"], "sourceUrl": c.get("sourceUrl")})]
    for it in news:
        e = thumbs.get(it.get("id")) or {}
        if not e.get("file") or e.get("wide") is not True or it["id"] in seen:
            continue
        if is_trusted(it):
            continue
        name, dom = publisher_of(it)
        if key_of(name, dom) in review["decided"]:
            continue
        review["pending"].append({"id": it["id"], "title": it.get("title", ""), "url": it.get("url", ""),
                                  "sourceUrl": it.get("sourceUrl", ""), "publisher": name, "domain": dom,
                                  "added": date.today().isoformat()})

    open_batch = any(not b.get("closed") for b in review["sent"])
    if len(review["pending"]) >= BATCH and not open_batch and has_gh:
        batch = review["pending"][:BATCH]
        try:
            try:
                gh("label", "create", LABEL, "-R", REPO, "--color", "FFD84A", "--force")
            except Exception:
                pass
            url = gh("issue", "create", "-R", REPO, "--title",
                     f"Review {len({key_of(c['publisher'], c['domain']) for c in batch})} publishers for the trusted list",
                     "--label", LABEL, "--body-file", "-", input_text=issue_body(batch)).strip()
            num = int(url.rstrip("/").split("/")[-1])
            review["sent"].append({"issue": num, "opened": date.today().isoformat(), "ids": [c["id"] for c in batch]})
            review["pending"] = review["pending"][BATCH:]
            print(f"publisher review: opened {url}")
        except Exception as ex:
            print(f"publisher review: couldn't open the review issue: {ex}")
    save(REVIEW, review)
    print(f"publisher review: {len(review['pending'])} of {BATCH} candidate stories collected"
          f"{' (a review is open)' if open_batch else ''}")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--preview":  # show the issue text for what's collected so far
        r = load(REVIEW, {})
        print(issue_body(r.get("pending", [])))
        sys.exit(0)
    try:
        main()
    except Exception as ex:
        print("publisher review: skipped,", ex)
