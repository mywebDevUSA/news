# AI in higher education news

A small web app that shows news about AI in colleges and universities as cards, each linking to the original article. AI tools that are free with a .edu or university account come first and get a yellow **Free with .edu** badge. Readers can filter by Free for .edu, Campus AI tools, Research and Policy, and search by keyword.

Each day starts with a **briefing**: a short intro that ties the week's big news to what's happening in higher-ed AI, followed by notes on campus security and policy and on students entering the workplace. Every card has a **Why it matters** note for professors and students. The **Campus AI tools** tab puts tools that help instructors first (marked **For instructors**), and a **Careers** tab collects stories about AI and jobs.

It's a static site: plain HTML, CSS and JavaScript with no build step and no server code. Stories live in `data/news.json`. A small script (`scripts/update-news.mjs`) adds new stories from Google News, and a GitHub Actions workflow runs it every weekday morning.

## What's in the folder

| File | What it does |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app itself |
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
  "date": "2026-12-19",
  "source": "Outlet name",
  "url": "https://...",
  "addedAt": 0,
  "curated": true
}
```

`category` is `tools`, `research`, `policy` or `careers`. Hand-added stories marked `"curated": true` that are free with .edu stay in the feed even after `KEEP_DAYS`, until you remove them.

## Good to know

- **Automatic stories are less polished than hand-picked ones.** The updater sorts and badges stories by keywords, so now and then a story may be miscategorized. Automatic stories also show the outlet's headline, usually without a summary or an "offer" line. Always check an offer's terms at the source.
- **Links from automatic stories open through Google News**, which forwards readers to the original article.
- **Google News could change or limit its RSS search.** If stories stop arriving, check the **Actions** tab on GitHub for errors, or add other feeds in `FEEDS`.
