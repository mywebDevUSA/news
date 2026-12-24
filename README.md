# AI in higher education news

A small web app that shows news about AI in colleges and universities as cards, each linking to the original article. AI tools that are free with a .edu or university account come first and get a yellow **Free with .edu** badge. Readers can filter by Free for .edu, Campus AI tools, Research and Policy, and search by keyword.

Each day starts with a **briefing**: a short intro on the most important higher-ed AI news, followed by notes on campus security and policy and on students entering the workplace. Every card has a **Why it matters** note for professors and students. The **Campus AI tools** tab puts tools that help instructors first (marked **For instructors**), and a **Careers** tab collects stories about AI and jobs.

It's a static site: plain HTML, CSS and JavaScript with no build step and no server code. Stories live in `data/news.json`. A small script (`scripts/update-news.mjs`) adds new stories from Google News, and a GitHub Actions workflow runs it every weekday morning.

## What's in the folder

| File | What it does |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app itself |
| `assets/favicons/`, `data/sources.json` | Saved favicons for news sources, and the list that matches each source's domain to its name and favicon file |
| `scripts/favicons.py` | Collects favicons for new sources (see "Source favicons" below) |
| `scripts/thumbnails.py`, `data/thumbs.json`, `assets/thumbs/` | Article images for story cards (see "Card images" below) |
| `assets/illustrations/`, `data/illustrations.json` | AI illustrations used on cards without an article image |
| `assets/icons/` | The seven icons (five topic icons plus Saved and Search). The page draws them from an inline copy (a "sprite") near the top of `index.html`; if you replace an icon file, update the sprite too |
| `seasonal.js` | Date logic for the seasonal notes and the world-events line |
| `data/seasonal-hooks.json` | The "This week on campus" notes and when each one shows |
| `data/world-events.json` | The "Around the world" line (sports and other big events). **Refresh every year** |
| `data/news.json` | The stories (starts with 11 hand-picked ones) |
| `scripts/update-news.mjs` | Finds new stories and adds them to `news.json` |
| `scripts/config.mjs` | Search terms, extra RSS feeds and how long to keep stories |
| `.github/workflows/update-news.yml` | Runs the updater on GitHub when a Claude briefing run starts it (or when you click **Run workflow**) |
| `favicon.svg`, `manifest.webmanifest` | Icon, and lets people add the app to a phone's home screen |

## Preview it on your computer

The page loads `data/news.json`, so it has to be opened through a web server, not by double-clicking `index.html`. From this folder, run one of these:

```
npx serve .
```
or
```
python3 -m http.server 8000
```

Then open the address it prints (for example http://localhost:8000).

## Host it

### Option A: GitHub Pages (free, and the news updates itself)

1. Create a new repository on GitHub and upload everything in this folder, including the hidden `.github` folder. On a Mac, press Cmd+Shift+. in Finder to show it.
2. In the repository, go to **Settings → Pages**. Under "Build and deployment," choose **Deploy from a branch**, pick `main` and `/ (root)`, and save.
3. Go to **Settings → Actions → General → Workflow permissions**, choose **Read and write permissions**, and save. This lets the updater save new stories.
4. To test it, open the **Actions** tab, choose **Update news**, and click **Run workflow**.

Readers can **share** any story (X, Facebook, LinkedIn, WhatsApp, text, email or a copied link) with a link that opens that story on this site, **save** stories or the day's briefing for later (a full copy is kept in their browser and shown in the **Saved** tab, even after the story leaves the feed), and **dismiss** stories they've read with the × in a card's corner (stored only in their own browser, with Undo and a "Show dismissed stories" link). Text in `news.json` can mark key phrases as `**bold**`.

Dates on the site are shown in each reader's own time zone ("Today's briefing · published 7:41 AM", "2 hours ago").

Your site will be at `https://<your-username>.github.io/<repository-name>/`. After that it's updated by the daily Claude briefing runs.

### Option B: Netlify, Vercel or Cloudflare Pages

Put the folder in a GitHub repository (step 1 above) and connect the repository to the service. No build command is needed, and the publish directory is the root folder. The GitHub workflow still adds new stories, and the service redeploys after each one.

### Option C: Your own web server

Copy the files to the server. To keep the news current, run the updater once a day with cron (needs Node 18 or newer):

```
7 0 * * 1-5  cd /path/to/ai-higher-ed-news && node scripts/update-news.mjs
```

## Who writes the briefing and notes

A Claude scheduled task runs at 1:41 AM Eastern on weekdays, so a fresh briefing is up before morning in Europe and the Americas, and a second edition runs at 3:41 PM Eastern Sunday through Thursday, in time for morning readers in Asia and Australia. Each run first starts the GitHub updater, waits for it to finish, then edits the results. (GitHub's own timer isn't used, because GitHub often runs scheduled jobs hours late.) The Claude task reviews the new stories, removes duplicates and off-topic items, writes the **Why it matters** notes and the day's briefing, and saves `data/news.json` back to this repository. The briefing lives in the `intro` part of `news.json`. If a run is skipped, the site still works: it keeps the last briefing and stories until the next run.

## Changing what it collects

Edit `scripts/config.mjs`:

- **`QUERIES`**: the Google News searches. Free-for-.edu and campus-wide deals come first.
- **`FEEDS`**: any extra RSS feeds you want included.
- **`FREE`**: the phrases that earn the Free with .edu badge.
- **`INSTRUCTOR_TOOLS`** and **`INSTRUCTOR`**: the tools and words that earn the For instructors badge.
- **`KEEP_DAYS`** and **`MAX_STORIES`**: how long stories stay and how many are kept.

To see what a run would add without changing anything:

```
node scripts/update-news.mjs --dry-run
```

## House style: American English

The site uses American English ("grading", not "marking"). `scripts/style.mjs` holds the list of British words and their American replacements. The headline updater converts new headlines automatically, and the Claude briefing runs check the whole file before saving with:

```
node scripts/check-style.mjs --fix
```

It fixes the clear-cut cases and lists anything left to fix or review. Add words to the list in `style.mjs` if you spot others.

## Original reporting and site pages

Besides the news briefing, the site publishes its own articles and a few fixed pages. All are built by `scripts/build-site.mjs` from text files, and GitHub rebuilds them whenever those files change (`.github/workflows/build-site.yml`).

| Text file | Page |
|---|---|
| `content/articles/YYYY/MM/<slug>.md` | `/articles/YYYY/MM/<slug>/`: the article (its address never changes) |
| `content/pages/about.md`, `standards.md`, `privacy.md`, `terms.md` | `/about/`, `/standards/`, `/privacy/`, `/terms/` |
| `content/pages/submit.html` (+ `submit.js`) | `/submit/`: the submission form |
| (all articles) | `/archive/` and `/archive/YYYY/MM/`, `/feed.xml` (RSS), `data/articles.json` (home page cards) |

An article file starts with details between `---` lines, then the text in Markdown:

```
---
title: "Headline"
slug: short-lowercase-words        # part of the permanent address; never change it
byline: Jane Doe
date: 2026-12-24                   # publication date (also part of the address)
updated: 2026-12-26                # add when the article changes after publication
categories: [research, policy]     # free, tools, research, policy, careers; the card uses the first
summary: "One or two sentences for cards and link previews."
image: assets/articles/2026/12/short-lowercase-words/lead.webp
imageAlt: "Description of the image"
imageCredit: "Photo: Jane Doe"
corrections:
  - date: 2026-12-26
    note: An earlier version misstated the number of courses surveyed.
---
Article text. Link sources like [the survey](https://example.edu/survey). Use ## for subheadings.
```

Each article page has link-preview tags (title, description, image), structured data for search engines, the byline, publication and "Updated" dates, and a Corrections section at the bottom when there are corrections. New articles from the last two weeks lead their section on the home page with an "Original reporting" label. Site name, address and owner are in `data/site.json`; replace the bracketed placeholders there, in `index.html`'s footer and in `content/pages/`.

### Submissions and the review page

- **`/submit/`** checks every field, keeps a draft on the contributor's device, shrinks large photos, and posts to **`/api/submit`** (`netlify/functions/submit.mjs`). The function checks everything again, stores the submission and images **privately in Netlify Blobs** (never in this public repo), limits each connection to 5 submissions an hour, ignores bots that fill in a hidden field, and opens a GitHub issue that tags the owner. The issue has a link to the review page but no draft details or email.
- **`/admin/`** (not indexed by search engines) is the review page, backed by **`/api/admin/*`** (`netlify/functions/admin.mjs`). Sign in with the admin password to see submissions, the contributor's private details (email, sources, conflicts, AI use), edit the article, preview it, and **Publish**, **Don't publish** or **Delete**. Publishing makes one commit to the `dev` branch with the article file and its images; GitHub then builds the pages, and the article is live in about 3 minutes. **Published articles** can be edited there too, with an optional correction note (shown at the bottom of the article) that also sets the Updated date.
- Submissions that aren't published are deleted automatically after 90 days, as the privacy policy says. Ten wrong passwords in an hour lock the review page for that connection for the rest of the hour.

Settings (Netlify: Project configuration → Environment variables):

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | the review page password |
| `GITHUB_TOKEN` | a fine-grained GitHub token for this repo with **Contents** and **Issues** set to read and write |
| `GITHUB_BRANCH` | optional; where articles are published (default `dev`; set `main` when the live site is in use) |

## Like button and "Trending"

Each card has **Like**, **Save** and **Share**. Likes and "Read at" clicks are kept **only in the reader's own browser** (`localStorage` keys `likes` and `reads`); nothing is sent anywhere. In each topic, the reader's top story over the past 7 days gets a yellow **Trending** label in its top-left corner: a like counts 2, each read click 1, and the score must be at least 1, so a single like or click is enough (`TRENDING_MIN` in `app.js`).

## Embed

The **Embed** button on each card opens a dialog that builds a copy of the story for instructors to paste into **Canvas**, **Blackboard**, **email**, **another website or LMS** (Moodle, D2L Brightspace…) or **plain text**. Each version has its own paste instructions and a live preview. The copy holds the image (optional), the summary (optional), "Why it matters", a link to the article and a link back to this site.

- HTML versions use inline styles only (course sites and email strip style sheets); the email version is a single table so it survives Gmail and Outlook. **Copy formatted** puts rich text on the clipboard for editors with no HTML view and for email; **Copy code** copies the HTML.
- Accessibility: a real heading at the level the instructor picks (Heading 2–4, "Why it matters" one level below), the image marked decorative (`alt=""`) with a visible credit, descriptive underlined links ("Read the full story at …"), text contrast of 7:1 or more, and `lang="en"`.
- The link back ("See this story on …") opens the story itself, even after it leaves the feed (see **Story archive**). Images and links point to whichever copy of the site the instructor is on, so copy embeds from the live site. Article images stay on the site for a year after their story leaves the feed (`KEEP_DAYS` in `scripts/thumbnails.py`), so older embeds keep their picture.

## Story archive

`scripts/archive-stories.mjs` (run on GitHub after each headline pull and briefing push) keeps a copy of every story at `data/stories/<id>.json`. When a shared link or embed points to a story that has left the feed, the site shows that story on its own with a note that it's from the archive. A duplicate that was merged away (`mergedIds`, or a link listed in the kept story's `alsoSeen`) points to the story that was kept. Links to unknown stories open the front page with a short note.

## Wide cards (desktop)

On desktop each topic section can open with a wide, two-column card. It goes to the highest-ranked of the section's **top 6 stories** whose **own article image** is strong; illustrations never get it. If none of those 6 qualifies, the section has no wide card.

`scripts/widecheck.py` (run on GitHub after `thumbnails.py`; needs Tesseract) marks each article image in `data/thumbs.json` with `"wide": true/false`. An image is turned down (`wideWhy` says why) if either:

1. It has more than 5 readable words, not counting a logo, watermark or credit in the bottom-left corner.
2. About half or more of it is one flat color (solid background).

**Trusted publishers come first:** an image from a publisher listed in `data/trusted-sources.json` (matched by the story's source name, the part before "(via …)", by its link's domain, or for universities and colleges, community colleges included, by an academic address such as `.edu`, `.ac.uk` or `.edu.au`, listed in `academicSuffixes`) can always be wide, whatever the checks find (`wideTrusted`). Edit that list to add or remove publishers.

**Reviewing new publishers:** `scripts/publisher_review.py` (run on GitHub after `widecheck.py`) collects stories whose images pass both checks but whose publisher isn't trusted or decided yet (`data/publisher-review.json`). At 20 stories it opens a GitHub issue labeled "publisher review" that tags the owner, with a checkbox per publisher. Tick the ones to trust and close the issue; the next headline run adds them to `data/trusted-sources.json` and records the rest as not trusted, so they aren't asked about again.

Turned-down images still appear on regular cards. To overrule the check for a story, add `"wideHand": true` (or `false`) to its entry in `data/thumbs.json`. Test any image with `python scripts/widecheck.py path/to/image.webp`.

## One card per story

Several outlets often cover the same news with different headlines ("UVA to offer free ChatGPT access…" and "UVA opens ChatGPT Edu… on Jan. 5"). `scripts/dupes.mjs` holds the shared "same story?" test: it weights words by how rare they are in the feed, so sharing "UVA" counts for far more than sharing "students".

- The headline updater skips a new headline that matches a story already in the feed, and records it on that story (`alsoSeen`).
- After each headline pull, and in every Claude briefing, this runs:

```
node scripts/check-duplicates.mjs --fix
```

It merges clear-cut repeats where one copy is an automatic headline pull, keeping the written-up story. It lists anything left: `SAME?` (very alike) and `CHECK` (somewhat alike). Settle each pair by hand:

```
node scripts/check-duplicates.mjs --merge KEEP_ID DROP_ID      # same news: keep one card
node scripts/check-duplicates.mjs --distinct ID_A ID_B         # different news: stop flagging the pair
```

A merged copy's headline and link stay on the surviving story, so it can't come back on the next pull.

## Adding a story by hand

Add an entry to `items` in `data/news.json`:

```json
{
  "id": "short-unique-id",
  "title": "Headline",
  "summary": "One or two sentences.",
  "category": "tools",
  "freeEdu": true,
  "offer": "Free for 12 months · redeem by Dec 31, 2026",
  "whyItMatters": "A few lines on why this matters to professors and students.",
  "forInstructors": false,
  "tools": ["Tool name"],
  "tags": ["syllabus-policy", "academic-integrity"],
  "date": "2026-12-19",
  "source": "Outlet name",
  "url": "https://...",
  "addedAt": 0,
  "curated": true
}
```

`category` is `tools`, `research`, `policy` or `careers`. Hand-added stories marked `"curated": true` that are free with .edu stay in the feed even after `KEEP_DAYS`, until you remove them.

`tags` is optional. It helps a story rise to the top when it fits the current seasonal note (see below).

## Seasonal notes ("This week on campus")

At the top of the All tab, readers see one short note tied to the academic calendar (syllabus prep, census day, midterms, finals, commencement and so on), plus at most one "Also this week" line. Each note has two or three versions that rotate between visits, a button that opens the matching stories, and an × to hide it. When nothing is in season, the evergreen note "Keep the thinking human" shows instead.

- **Timing:** notes are set from typical US semester dates. Readers can change their own term dates, pick a quarter calendar, and set census day (10, 12, 21 or 45) under the ⚙ **Settings** button. Settings stay on that reader's device. Thanksgiving is worked out automatically.
- **Stories that fit the note** move up the feed, right after free-for-.edu stories. Nothing is hidden. A story fits when its `tags` include one of the note's `boostTags`, or its text includes one of the note's `keywords`. The daily Claude runs add tags from this list: `syllabus-policy`, `academic-integrity`, `ai-detection`, `assessment-redesign`, `exam-design`, `process-pedagogy`, `oral-assessment`, `grading`, `ai-feedback`, `course-design`, `course-evaluation`, `student-perspectives`, `first-day`, `retention`, `learning-analytics`, `early-alert`, `ai-tutoring`, `student-privacy`, `data-security`, `institutional-policy`, `faculty-development`, `faculty-careers`, `new-faculty`, `careers`, `workforce`, `ai-literacy`, `curriculum`, `advising`, `research`, `publishing`, `peer-review`, `sustainability`, `ai-ethics`, `accessibility`.
- **To edit a note**, change `data/seasonal-hooks.json`. Windows are either fixed dates (`"start": "10-01", "end": "10-31"`) or days before/after a term date (`"anchor": "fallStart", "startOffsetDays": -14, "endOffsetDays": 10`). Priority 1 wins. Keep the copy in American English and leave out statistics you can't source.
- **Preview another day:** add `?asof=2027-03-15` to the address (for example `https://collegeainews.netlify.app/?asof=2027-03-15`).

## Source favicons

Each card shows the source's favicon in the line under the headline and in "Read at …". Favicons are saved in this repo, so readers' browsers only ever load files from our own site. Nothing is fetched from other sites when the page loads, and no outside favicon service is used.

- **How they're collected:** `python scripts/favicons.py` (needs Pillow; `pip install pillow cairosvg`). For each new source domain it looks on the homepage for `apple-touch-icon`, then `icon` (largest size first), then `/favicon.ico`, converts what it finds to a 32×32 PNG, saves it as `assets/favicons/<domain>.png` and records it in `data/sources.json`. Domains ignore "www.".
- **It runs on GitHub, automatically:** as part of the "Update news" workflow, and in the "Source favicons" workflow whenever `data/news.json` is pushed (for example by the daily Claude runs). It needs the open internet, which GitHub has.
- **If a fetch fails** for any reason, the source is quietly recorded as `"favicon": "fallback"` and its cards show our own `favicon.svg`. Fallback sources are retried once a week.
- **To use your own icon for a source,** drop a file named for the domain into `assets/favicons/` (for example `assets/favicons/insidehighered.com.png`; PNG, SVG, ICO, JPG, GIF or WebP) and push it. GitHub then updates `data/sources.json` by itself. The script never replaces a file that is already there.
- **Matching stories to sources:** by the publisher's address (`sourceUrl`, saved by the headline pull for Google News stories), otherwise by the story's link, otherwise by the source name.

## Card images

Every story card shows an image across the top.

- **Article images first.** `python scripts/thumbnails.py` runs on GitHub right after the favicon script. For each story with a direct article link, it reads the article's `og:image`, keeps it only if it looks like a real photo (big enough, landscape, not a logo or a site-wide default), and saves a 750 × 393 WebP in `assets/thumbs/` with an "Image: <publisher>" credit. Stories linked through Google News have no article address to read. A story with no good image is retried on up to 3 days.
- **Illustrations otherwise.** Cards without an article image get an AI illustration for their topic (`assets/illustrations/careers/`, `policy/`, `research/` or `tools/`; "Free for .edu" stories use `free/`), labeled "Image: Campus AI News". Each story keeps the same one, and the same scene doesn't appear on neighboring cards. To add a topic, put its images in `assets/illustrations/<topic>/`, list them in `data/illustrations.json`, and add the topic to `IMAGE_TOPICS` in `app.js` and `CATEGORIES` in `scripts/thumbnails.py`.
- **To replace or block an image:** drop your own `assets/thumbs/<story-id>.webp` (the script never replaces it), or set `"reject": true` on the story's entry in `data/thumbs.json` and delete its file, and the card falls back to an illustration.
- Images are fetched on GitHub, never by readers' browsers.

## Around the world line

A one-line strip under the header names one big event at a time (Super Bowl, March Madness, the Women's World Cup and so on), from a few days before it starts until the day after it ends. Readers can hide an event with × or turn the line off in Settings. It uses plain text and an emoji only, no logos.

**Refresh `data/world-events.json` every year.** The dates are for 2027 only. Add an event only once its dates are confirmed.

## Good to know

- **Automatic stories are less polished than hand-picked ones.** The updater sorts and badges stories by keywords, so now and then a story may be miscategorized. Automatic stories also show the outlet's headline, usually without a summary or an "offer" line. Always check an offer's terms at the source.
- **Links from automatic stories open through Google News**, which forwards readers to the original article.
- **Google News could change or limit its RSS search.** If stories stop arriving, check the **Actions** tab on GitHub for errors, or add other feeds in `FEEDS`.
