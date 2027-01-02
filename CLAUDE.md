# CLAUDE.md

Handoff guide for Claude Code on **Tarmac Time** (`https://tarmactime.com`). Facts below were checked against `main` of `Andrew-JB6/tarmactime.com` and the live services named here. Never commit secrets, tokens, API keys, or passwords.

## Product and brand

**Tarmac Time** is a pilot-jobs-first business aviation hiring platform. The newsletter is secondary.

- Primary goal: make finding pilot jobs by flight time dead simple.
- Every public posting names the employer and uses a direct **Sourced** apply link.
- **Zero locks, zero paywalls, zero forced sign-ups.** Competitors named in positioning: FlightHired and BizJetJobs.
- Focus **pilots only** for now. Do not add maintenance or flight-attendant popups. Do not restore Past Issues / Archive, a Contract Jobs tab, or Operators / Criteria pages.
- Instagram: `@tarmac.time` (daily posts; job posts tagged `Sourced`). Profile URL used in homepage JSON-LD: `https://www.instagram.com/tarmac.time/`.
- Newsletter archive on Beehiiv: `https://tarmactime.beehiiv.com/`.

Public copy on the homepage currently includes:

- Hero after the jet intro: `Pilot jobs, sourced straight from the operator.`
- Lede: `Pick your flight time. Go straight to the employer. Every job is open.`

## Non-negotiable design and copy rules

These rules apply to homepage and chrome. Tests already lock several of them.

### Footer (every public HTML page)

The footer MUST contain only these, in this order:

- links `Jobs`, `Time Bands`, `Subscribe` (at least 44px tall to tap)
- credit text `© 2026 Tarmac Time`
- `/assets/logo-horizontal.svg`

Never include `Created by Andrew Brecht`, `LLC`, `®`, or any link to `andrewbrecht.com` or Andrew's personal site anywhere on `tarmactime.com`.

Shared chrome lives in `scripts/site-chrome.mjs` (`footerHtml()`). Hand-maintained pages (`index.html`, `jobs/index.html`, `404.html`) must match.

### Header

- Homepage (`index.html`): text-only wordmark `Tarmac Time` in the top-left. No jet icon.
- Other public pages currently still render `/assets/logo-mark.svg` beside the wordmark via `scripts/site-chrome.mjs` `headerHtml()`, `jobs/index.html`, and `404.html`.
- Nav on every page is exactly `Jobs`, `Time Bands`, `Subscribe`.

### Homepage typography and color

- Fonts (2 max): `Cormorant Garamond` (600, regular/italic) and `Outfit` (400/500). Loaded from Google Fonts in `index.html` and `scripts/site-chrome.mjs`.
- Homepage text colors (3 max): cream `#EFE6D4`, gold `#C9A24A`, black `#0B0B0B` (on gold buttons). See `.home-page` rules in `styles.css`.
- `:root` in `styles.css` also defines `--muted: #cbbfa6` and `--gold-light: #e0bc6c` for the wider site.

### Homepage jet intro

Implemented in `index.html`, `home.js`, and `styles.css`.

- Loads on every `/` visit: reload, logo click, and return from `/jobs/`. Logo and footer lockup clicks call `location.reload()`. `pageshow` with `event.persisted` also reloads.
- Intro copy is only `Tarmac Time`. No `Skip intro`. No `Scroll to take off`.
- Holds ~1.5s on the still (`HOLD_MS = 1500` in `home.js`), then plays. Early scroll, wheel, touch, or arrow/space/enter also starts takeoff; continued scrolling speeds the clip up.
- Collapses onto `#home-start` with zero black dead space. After `intro-complete`, the intro is `display: none`. Scroll-up cannot restore the jet.
- The takeoff is a muted inline 60fps H.264 clip in which the jet rolls, lifts off, and flies up out of the frame before the empty runway fades to black. Landscape screens get `/assets/takeoff-1080p.mp4` (3.3s). Portrait screens get `/assets/takeoff-tall.mp4` (3.5s): the full jet across the screen width, with open `#0B0B0B` sky above so it leaves through the top of the screen.
- The matching `-poster.webp` is each clip's first frame, and both share the `.takeoff-media` box so the hand-off never moves the jet. iPhones in Low Power Mode refuse to play any video, so the takeoff must never depend on it: when playback is refused or never starts, `home.js` draws the same takeoff from `/assets/takeoff-1080p-frames.bin` or `/assets/takeoff-tall-frames.bin` (30fps WebP frames in one file, fetched only then). Test that path as well as the video. If the clip stalls partway, the backup cannot load, or the phone is turned mid-intro, the intro moves on to the jobs.
- The clips are built in `scripts/takeoff/` from the 62 stills in `assets/takeoff-1080p/`, which the page does not load: `render-master.py` (once for the master, once with `climb`), `cut-jet.py` on the master's last frame, `render-ground.py`, `render-exit.py` (`wide` and `tall`), then `encode.sh`. The camera only tracks backwards: never add a zoom, and keep the runway lights receding at one steady rate from start to finish. In `timeline.py`, `SPEED` is the pace of the whole takeoff and `CLIMB` is how much faster the jet climbs away, building up over `CLIMB_FRAMES` from liftoff while the runway keeps its pace; re-render to change it, since raising the playback rate would skip frames unevenly. If the timing changes, check `ROTATE_AT` and `FADE_BEFORE_END` in `home.js`.
- Bump the `?v=` on `home.js` and `styles.css` in `index.html` when the intro changes, so cached copies match the page.
- `prefers-reduced-motion: reduce` skips the animation and finishes immediately.

### Homepage simplicity

- No gold eyebrow tags such as `DIRECT OPERATOR LISTINGS` or `ABOUT TARMAC TIME`.
- No job-count numbers in homepage CTAs. Use `View all pilot jobs`, not `View all 93 pilot jobs`.
- Flight-time browsing only on the homepage. No aircraft-family browsing there.
- No 4 stats boxes. No 3-step section.
- No homepage search bar.

Current `#home-start` order on `main`:

1. Jobs hero (`Open positions` → `/jobs/`)
2. Browse by flight time (`#bands`)
3. What’s hiring right now (`#featured-jobs`, 6 cards)
4. Newsletter (`#join`)
5. New openings, every day at 11 AM (`#daily`), with the Instagram link. Never put that link in the footer.
6. About the creator (`#creator`) — added on `main` after PR #14; photo `/assets/andrew-brecht.webp`, LinkedIn button

`scripts/generate-site.mjs` rewrites only the `<!-- bands:start -->` / `<!-- bands:end -->` `<!-- jobs:start -->` / `<!-- jobs:end -->`, and `<!-- signup:start -->` / `<!-- signup:end -->` markers. Other homepage sections stay as committed in `index.html`.

### Job cards (homepage, `/jobs/`, and generated landing pages)

Keep ultra-clean. Every job card on the site shows only:

- operator
- role title
- location (only when listed)
- flight-time band
- pay (only when disclosed; `payUnit !== "bonus"`)
- `Sourced` apply link

Never show filler such as `Direct operator listing`, `Pay not listed`, `Base not listed`, `Verify on employer site`, badges, requirement lists, or hours lines. `renderJobCard()` in `scripts/parse-issue.mjs` draws the homepage and landing-page cards. `card()` in `jobs.js` draws the same fields on `/jobs/`. Change both together.

Every `Sourced` button looks the same on every page: a pill with a gold `#C9A24A` outline and gold text. On hover, keyboard focus, and tap it fills gold with black `#0B0B0B` text over 0.2s. The one rule for it is `.home-job-footer .home-job-apply` at the end of `styles.css`.

The homepage shows the six newest open jobs, picked automatically at each refresh. No jobs are pinned.

### Newsletter form

- One shared component: `signupHtml()` in `scripts/site-chrome.mjs`. It appears on the homepage, `/jobs/`, every `/time-bands/` page, every job page, and the low-time guide. Change the copy there only, then update the copies in `index.html` and `jobs/index.html`.
- Heading `Every pilot job, every Tuesday.` Subline `Get the full weekly roundup of pilot jobs, sorted by flight time, every Tuesday. Free.`
- Vertically stacked column. Desktop width is `32rem` (512px) in `styles.css` (`.newsletter .join-form`).
- Full-width gold pill button labeled `Send me the Tuesday roundup`.
- `First name` stays functionally optional: the input is **not** `required`. The label must **not** say `Optional`.
- Email is required.
- Hidden honeypot field: `company`.
- `#join` uses `scroll-margin-top: 5.75rem` so the heading clears the sticky header on mobile.
- Submit posts JSON to the Worker URL in `join.js`: `https://tarmactime-signup.tarmactime.workers.dev/`.

## Current `main` snapshot

Checked on `main` at `f322e4f`, Dec 28, 2026:

- `data/jobs.json`: `publicIssueCount` 19, `postingCount` 47, 24 employers
- 14 postings list no hours, so they have no time band and appear on no time-band page
- `sitemap.xml` has 25 URLs
- `data/posts.json` is the committed Beehiiv post list fallback
- `data/issue-sources/` holds the public issue HTML files used when `BEEHIIV_API_KEY` is unset
- `data/job-status.json` holds the last link check for each job

These counts change when the daily refresh runs. Do not hard-code them into homepage CTAs.

## Public routes on `main`

Indexable pages in `sitemap.xml` (25; the count follows open jobs):

| Path | Source |
| --- | --- |
| `/` | `index.html` (hand-maintained; generator updates band and featured-job markers) |
| `/jobs/` | `jobs/index.html` + `jobs.js` (hand-maintained) |
| `/jobs/part-135/` | generated by `scripts/generate-site.mjs` |
| `/time-bands/` | generated |
| `/time-bands/low-time/` | generated |
| `/time-bands/middle-time/` | generated |
| `/time-bands/high-time/` | generated |
| `/aircraft/` | generated |
| `/aircraft/<family>/` | generated; a family with no open jobs keeps its page as `noindex` and leaves the sitemap |
| `/resources/low-time-business-aviation/` | generated |
| `/salaries/` | generated |

Also present, not in the sitemap:

- `404.html` (`noindex`)
- `robots.txt` allows `/` and names `https://tarmactime.com/sitemap.xml`
- `CNAME` = `tarmactime.com`
- `.nojekyll` so GitHub Pages serves the static tree as-is

Removed and must stay gone: `/archive/`, `/issue/`, `/issue/<slug>/`, `/latest/`, `/contract-jobs/`, `/operators/`, `/criteria/`, `gate.js`, `operators.js`.

Time bands:

- Low Time: 200–1,000 hours
- Middle Time: 1,001–2,000 hours
- High Time: 2,001+ hours

Aircraft family slugs currently generated: `king-air`, `citation`, `challenger`, `gulfstream`, `pc-12`, `pc-24`, `caravan`, `learjet`, `hawker`, `phenom`, `vision-jet`, `falcon`, `embraer`, `cessna`, `beaver`, `casa`, `dash-8`, `crj`, `boeing`, `sabre`, `global`, `hondajet`. A new family also needs its label in `AIRCRAFT_LABELS` in `jobs.js`. Family matching lives in `scripts/parse-issue.mjs` (`AIRCRAFT_FAMILIES`).

## `/jobs/` board

`jobs/index.html` + `jobs.js` load `/data/jobs.json`.

Filters: Keyword, Time band, Aircraft family, Seat, State, Pay listed only. Seat leaves out `Contract`. State lists only two-letter codes that have an open posting.

Query params: `q`, `base`, `aircraft_q`, `band`, `op`, `aircraft`, `seat`, `state`, `pay=1`. Band aliases such as `Low Time` normalize to `low-time`. There is no Operation dropdown, but `op` links still filter.

Cards follow the job card rules above. The page also shows a live `N postings` count. Aircraft-family options show proper names such as `King Air`, and `?aircraft=` keeps the slug.

## Infrastructure, external IDs, and analytics

Non-secret IDs only.

### GitHub

- Repo: `Andrew-JB6/tarmactime.com`
- Hosted on GitHub Pages. `main` deploys automatically from the repository root.
- Custom domain file: `CNAME` → `tarmactime.com`

### Cloudflare

- Proxied (orange cloud) zone `tarmactime.com`
- Zone ID: `6538eb59a25b8f5fe116c77297629c78`
- Account ID: `f6483cc9b001be5402cf04cb82b4ed61`
- Worker: `tarmactime-signup` (source in `worker/`)
- Workers.dev host: `tarmactime-signup.tarmactime.workers.dev`
- Worker secrets (names only): `BEEHIIV_API_KEY`, `BEEHIIV_PUBLICATION_ID`, `GATE_SECRET`
- Cloudflare Web Analytics: active since Nov 26, 2026, `auto_install: true`, site tag `4a6301bade6a46cb8369f087b740bd4e`. Do not paste the analytics snippet token into the repo.

DNS currently held on the zone (proxied unless noted):

- Apex `A`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
- Apex `AAAA`: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
- `www` `CNAME`: `andrew-jb6.github.io`
- Mail stays DNS-only (Porkbun MX / SPF). Do not change DNS from this repository.

### Beehiiv

- Publication: `pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06` (newsletter issues and subscribers)
- Worker signup sends `reactivate_existing: false`, `send_welcome_email: true`, `utm_source: tarmactime.com`, `referring_site: https://tarmactime.com`. A first name is sent as `custom_fields: [{ name: "first_name", value }]`.
- Browser calls are allowed only from `https://tarmactime.com` and `https://www.tarmactime.com`.
- Public posts list used by the site builder: `https://tarmactime-signup.tarmactime.workers.dev/posts`

### Google Search Console

- Property: `sc-domain:tarmactime.com`
- Sitemap: `https://tarmactime.com/sitemap.xml`

### Google Drive analytics setup

- Folder `Tarmac Time`: https://drive.google.com/drive/folders/1UTItSyedZtjdE4-0xjdkGs0JRDP8PHXQ
- Tracker Sheet (`Tarmac Time — Newsletter & Website Tracker`): https://docs.google.com/spreadsheets/d/1zpGhlkPU8oLBwrixTkc2j-M5bLnqZGqY52c45KXAVsg/edit
- Guide Doc (`Tarmac Time — Analytics & Tracking Guide`): https://docs.google.com/document/d/1P44i8yas-kbreLcRMLmButwap9qkr1b2QokZUIk6VXU/edit

Current tracker tabs: `Overview`, `Weekly Log`, `Newsletter Issues`, `Acquisition Sources`, `Website & Search`. There is no `Social Growth` tab yet.

## Social posts

Claude Code owns job-post creation. Clark, a separate Grok Bot agent, owns follows, audience growth, and LinkedIn outreach.

### Automated daily post

`.github/workflows/social-publish.yml` posts one Sourced job to Instagram `@tarmac.time` every day at 11:00 AM Arizona time. The Cloudflare Worker `tarmactime-instagram-trigger` (`workers/instagram-trigger/`) dispatches that workflow at 18:00 UTC. GitHub's own cron is a backup at `7 18 * * *`. Setup, secrets, dry runs, and recovery are in `social/PUBLISHING.md`. Worker deploy steps are in `workers/instagram-trigger/README.md`. Do not change the signup Worker `tarmactime-signup` when deploying the trigger.

- `social/publish.mjs` picks the job, renders the card, and records the result. `social/instagram.mjs` talks to Composio or the Instagram Graph API.
- It takes the newest job not in `social/posted.json` whose apply link checks as `open` right then. `unknown` links are passed over because nobody is there to look. If nothing qualifies, the day is skipped.
- Until the Instagram secrets exist, or from any branch but `main`, the run is a dry run.
- Instagram goes through Composio, or the Instagram API with Instagram Login if only `IG_USER_ID` and `IG_ACCESS_TOKEN` are set. It accepts JPEG only, so a `.jpg` copy is committed beside each PNG.
- **Exception to the no-direct-push rule:** this workflow pushes `social/published/` and `social/posted.json` straight to `main`, the same way the daily jobs refresh pushes its files. It pushes nothing else.
- The job is claimed in `social/posted.json` before posting, so a crash can never cause a double post. An `unconfirmed` or `pending` result may be live: check the account before posting again.
- `prepare` in `social/publish.mjs` skips a live run when `posted.json` already has today's Arizona date, so the Cloudflare trigger, the GitHub backup cron, and a 12:30 PM retry cannot post twice.

### Posts made by hand

Ask Claude Code: `make today's Instagram post`. The skill is `.claude/skills/instagram-post/SKILL.md`. The kit lives in `social/`. Full usage is in `social/README.md`.

- Instagram is jobs only: one Sourced job post per day, 11:00 AM Arizona time (MST, UTC-7). A post logged by hand counts as that day's post, and the automation then skips the day.
- Card design is the approved v2 layout (Dec 29, 2026): 1080×1350, photo fade, `Employer · City, ST`, sentence-case title, gold pay line only when pay is disclosed, 1–2 detail lines, gold `TARMACTIME.COM` wordmark. No Sourced tag, pills, icons, or frame. Fonts: Outfit and Cormorant Garamond. Colors: `#0B0B0B`, `#EFE6D4`, `#C9A24A`, white.
- Render with `node social/make-post.mjs` (next unposted open job, newest first) or `--id <job-id>`. Needs Google Chrome or Chromium. Output: `social/out/<date>-<slug>.png` plus Instagram and LinkedIn captions.
- Re-verify the employer apply link the day of posting with `scripts/job-status.mjs`. Never link FlightHired, FlyHire, BestPilotJobs, AeroScout, or another aggregator.
- Instagram captions end, in order, with `Save this, and tag a pilot who should see it.` then `We only repost publicly listed openings. Tarmac Time is not an employer or recruiter — apply through the original listing.` then hashtags. Write the apply URL out; Instagram links are not tappable.
- Never invent jobs, pay, or requirements. Use only `data/jobs.json` and the live employer page.
- `social/posted.json` logs published jobs so the same listing is never posted twice. The workflow logs its own posts with the Instagram post ID and link. Log a hand-made post only after Andrew publishes it.
- For hand-made posts, show Andrew the card and captions for review. Never post or schedule from a Claude Code session; only the workflow publishes.
- `@tarmac.time` is an Instagram Business account with no Facebook Page linked.
- LinkedIn is not automated.

## Open work and next priorities

### Social growth tracking (future)

Add a `Social Growth` tab to the Google Sheet. Track Instagram `@tarmac.time` only.

## Repository layout

```
index.html                 Homepage (hand-maintained except generated markers)
home.js                    Jet intro and homepage motion
nav.js                     Mobile menu toggle
join.js                    Newsletter form → Worker
jobs/index.html            Jobs board shell
jobs.js                    Client-side jobs board
styles.css                 Site-wide CSS, including homepage type/color/intro rules
404.html                   Not-found page
robots.txt
sitemap.xml                Generated
CNAME                      tarmactime.com
.nojekyll
favicon.ico, favicon-32.png, favicon-512.png
og-thumbnail-1200x630.png
assets/                    Logos, takeoff clips and the stills they are built from, creator photo
data/jobs.json             Generated public board
data/sourced-jobs.json     Openings found outside the newsletter (input)
data/posts.json            Committed Beehiiv post list fallback
data/issue-sources/        Sanitized HTML for public issues
data/job-status.json       Last link check for each job
data/feed-jobs.json        Last successful result of each employer feed
jobs/part-135/             Generated Part 135 landing page
time-bands/                Generated time-band pages
aircraft/                  Generated aircraft-family pages
resources/low-time-business-aviation/
salaries/
scripts/build-public-pages.mjs   Daily/public rebuild entry point
scripts/generate-site.mjs        Writes jobs.json, homepage markers, SEO pages, sitemap
scripts/parse-issue.mjs          Parses issue HTML into jobs and draws the shared job card
scripts/job-status.mjs           Checks employer links and takes closed jobs down
scripts/job-sources.json         Employer job feeds and the checked-operator list
scripts/job-feeds.mjs            Reads the feeds and keeps the pilot roles
scripts/job-fetchers.mjs         One fetcher per applicant tracking system
scripts/employer-facts.mjs       Reads missing hours and locations from employer postings
scripts/operators.mjs            Groups operators; used during generation, no public /operators/ page
scripts/site-chrome.mjs          Shared header, footer, signup, page shell
scripts/html-utils.mjs           Escape / slug / JSON-LD helpers
scripts/*.test.mjs               Site tests
social/                          Job-post kit (card, captions, photos, posted log) and the daily publisher
social/published/                Cards posted by the daily workflow
.claude/skills/instagram-post/   Claude Code skill for the daily job post
worker/src/index.js              Signup Worker
worker/wrangler.toml             Worker name tarmactime-signup
worker/test/*.js                 Worker tests (mocked fetch)
workers/instagram-trigger/       Cron Trigger that dispatches the daily Instagram workflow
.github/workflows/refresh-issues.yml   Daily jobs refresh
.github/workflows/social-publish.yml   Daily Instagram job post
.github/workflows/tests.yml            Full test suite on every pull request
```

There is no root `package.json`. The site is static HTML/CSS/JS. Node 22 is what GitHub Actions uses.

## Static page generation

Entry point:

```bash
ISSUE_DELAY_DAYS=0 node scripts/build-public-pages.mjs
```

What it does:

1. Fetches `https://tarmactime-signup.tarmactime.workers.dev/posts` and writes `data/posts.json`. If that request fails, it falls back to the committed `data/posts.json`.
2. Treats an issue as public once it is `ISSUE_DELAY_DAYS` old. The daily workflow sets `0`, so jobs post at the next refresh. **The script's own default is 30**, so set `ISSUE_DELAY_DAYS=0` when rebuilding locally or recent jobs drop off the board.
3. Loads issue bodies:
   - If `BEEHIIV_API_KEY` or `ISSUE_BODIES_JSON` is set, fetches `free_rss_content` (`data.content.free.rss`) from the Beehiiv API. `BEEHIIV_PUBLICATION_ID` defaults to `pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06`.
   - If the API key is missing, rebuilds from `data/issue-sources/`.
4. Calls `generateSite()` in `scripts/generate-site.mjs`, which writes:
   - `data/jobs.json`
   - sanitized `data/issue-sources/<slug>.html`
   - homepage band cards and featured job cards
   - `/time-bands/`, `/aircraft/`, `/jobs/part-135/`, `/resources/low-time-business-aviation/`, `/salaries/`
   - `sitemap.xml`
   - with `CHECK_LINKS=1` (set in the workflow), `data/job-status.json`, and it takes closed jobs down as described in `README.md`
5. Does **not** write `/archive/`, `/issue/<slug>/`, `/contract-jobs/`, `/operators/`, `/criteria/`, `/issue/`, or `/latest/`.

`scripts/operators.mjs` still groups operators so generation can assert every posting is accounted for. It does not publish an Operators page.

Job fields in `data/jobs.json` include `title`, `employer`, `location`, `state`, `icao`, `band`, `bandLabel`, `operation`, `aircraftFamilies`, `aircraftNames`, `aircraftModel`, `seat`, `hoursText`, `payText`, `payUnit`, `applyUrl`, `applyLabel` (`Sourced`), `slug`, and issue metadata.

### Sourced jobs (outside the newsletter)

`data/sourced-jobs.json` holds openings that did not come from an issue. `readSourcedJobs()` in `scripts/generate-site.mjs` adds them to the issue jobs before the link check, so the daily refresh checks them and takes closed ones down like any other job.

- Copy every fact from the employer's own posting. Leave out any value it does not state. Pay is yearly USD in `payMin` / `payMax`.
- `applyUrl` must be the employer's own posting. FlightHired, BizJetJobs, and LinkedIn are for finding leads only. A test rejects links to them.
- `added` is the day the job went on the board. It sets the order. A one-off that cannot be reliably verified open for 14 days comes down. `posted` is the employer's own date, when stated.
- Prefer adding an employer's whole feed over single openings. Add a one-off only when the employer has no readable job list, and only with a reliable closure check for that ATS.
- If a new ATS type is encountered, implement and test its feed parser and closure check in the same PR before adding its jobs.
- Do not change a `slug` after it is live. It is the page address and the Instagram log key.
- To take a job down by hand, delete its entry and rebuild.
- `closes` (`YYYY-MM-DD`) is the employer's stated last day to apply. The opening comes down after it.

### Employer job feeds

`scripts/job-sources.json` lists employer job feeds (`feeds`) and every operator already checked (`operators`, with `result` and `lastChecked`). Single verified openings stay in `data/sourced-jobs.json`. Never list one job in both.

- `scripts/job-feeds.mjs` keeps US pilot titles and turns each opening into the sourced-job entry format. `scripts/job-fetchers.mjs` holds one fetcher per system: `adp`, `applytojob`, `bamboohr`, `greenhouse`, `html`, `lever`, `paycom`, `paylocity`, `rippling`, `smartrecruiters`, `successfactors`, `ukg`, `workday`, `workgr8`.
- Paylocity and Workday limit how fast one address may ask. `politeFetch()` in `scripts/job-fetchers.mjs` sends their requests one at a time with a gap and asks again after a 429. Feeds that have waited longest for a good read go first.
- Feeds are fetched only with `CHECK_LINKS=1`. The last good result of each is saved in `data/feed-jobs.json`, which a rebuild without `CHECK_LINKS` uses. Each feed also stores `lastSuccessAt` and `lastSuccessCount`.
- Feeds are the source of truth. A job that belongs to an employer feed stays on the board only while that feed lists it. The first successful refresh where it is missing removes it.
- Never mass-delete on a bad day. If a feed errors, is rate-limited (429/403), times out, returns 0 jobs when it previously had some, or drops by more than 50% versus its previous successful count, keep its existing jobs unchanged, log the failure, and retry next run.
- A feed job does not age out while its feed lists it. Two "closed" link checks still take it down.
- Slugs and first-seen dates come from the saved copy or the current board, so page addresses stay put.
- Hours come from the posting's text through `readHours()`. Pay is kept only when the feed states a yearly salary.
- Feed options: `usOnly` (keep openings that name no country), `include` / `exclude` (title patterns), `operation`, `search` (Workday, SuccessFactors), `only` (one section of a shared SuccessFactors site), `link` / `place` / `body` (`html`).
- Before adding a feed, confirm the board is the employer's own and open enough postings to know the filter is right. Remove that employer's single openings only when the feed carries the same facts.

## Worker

Directory: `worker/`

- Name: `tarmactime-signup` (`worker/wrangler.toml`)
- Entry: `worker/src/index.js`
- Compatibility date: `2026-11-22`
- Deploy from `worker/`:

```bash
npx wrangler deploy
npx wrangler secret put BEEHIIV_API_KEY
npx wrangler secret put BEEHIIV_PUBLICATION_ID
```

`GATE_SECRET` is also stored as a Worker secret for leftover token helpers. The public site no longer ships `gate.js` or a subscriber reader.

## Instagram trigger Worker

Directory: `workers/instagram-trigger/`

- Name: `tarmactime-instagram-trigger` (`workers/instagram-trigger/wrangler.toml`)
- Separate from `tarmactime-signup`. Do not deploy this from `worker/`, and do not change the signup Worker when deploying the trigger.
- Cron `0 18 * * *` (11:00 AM Arizona) dispatches `social-publish.yml` on `main` with `dry_run: false`.
- Cron `30 19 * * *` (12:30 PM Arizona) dispatches once more if no live run succeeded that Arizona date.
- Secret name: `GH_DISPATCH_TOKEN` (fine-grained PAT, this repo only, Actions read and write).
- Deploy steps: `workers/instagram-trigger/README.md`.

Live routes still implemented in the Worker include `POST /` (subscribe), `GET /posts`, `GET /latest`, `GET /post/<id>`, and `POST /access`. The public website uses signup and `/posts`. Do not restore public issue pages just because the Worker still has reader endpoints.

Visitor-facing errors stay generic. A filled honeypot returns success and does not call Beehiiv.

## GitHub Actions

### Tests

`.github/workflows/tests.yml` (`Tests`) runs the full test suite on every pull request. It can only read the repository and uses no secrets. Do not merge while it is failing.

### Weekly job audit

`.github/workflows/weekly-job-audit.yml` runs Sundays at 15:00 UTC and on `workflow_dispatch`. It installs Playwright, loads every listing in a headless browser, compares that result with the daily checker, and if the checker called a verified-closed job open, opens a pull request that removes those jobs and names the ATS or host that was wrong. It never pushes to `main`.

### Refresh public jobs data

`.github/workflows/refresh-issues.yml` (`Refresh public jobs data`).

Triggers:

- cron `15 19 * * *` (daily)
- push to `main` touching the builder scripts, `index.html`, `sitemap.xml`, or the workflow file
- `workflow_dispatch`

Steps:

1. `node --test scripts/build-public-pages.test.mjs scripts/public-html.test.mjs scripts/jobs-board.test.mjs scripts/freshness.test.mjs`
2. `node scripts/build-public-pages.mjs` with `CHECK_LINKS=1`, `ISSUE_DELAY_DAYS=0`, and Actions secrets `BEEHIIV_API_KEY` and `BEEHIIV_PUBLICATION_ID`
3. Commit `index.html sitemap.xml jobs data time-bands aircraft resources salaries` if anything changed, message `Refresh the public jobs data and sitemap.`
4. Fail, and so email the owner, if an issue's jobs could not be read

These tests run before every refresh, so they must not depend on which jobs are open. A failure stops the daily update.

Actions needs permission to write to `main`. The workflow CI subset is smaller than the full local test command below.

### Publish daily Instagram post

`.github/workflows/social-publish.yml` (`Publish daily Instagram post`). Backup cron `7 18 * * *`, plus `workflow_dispatch` with a `dry_run` input that is on by default. The primary 11:00 AM Arizona start is the Cloudflare Worker in `workers/instagram-trigger/`. See Social posts above.

## Commands and testing

Full local test suite (mocked `fetch`; does not call Beehiiv or subscribe an address):

```bash
node --test worker/test/*.js workers/instagram-trigger/test/*.js scripts/*.test.mjs
```

This includes the social kit tests in `scripts/social-kit.test.mjs` and the publisher tests in `scripts/social-publish.test.mjs`.

Rebuild:

```bash
ISSUE_DELAY_DAYS=0 node scripts/build-public-pages.mjs
```

Without `BEEHIIV_API_KEY`, the script prints that it is rebuilding from committed HTML.

Idempotent rebuild check:

```bash
ISSUE_DELAY_DAYS=0 node scripts/build-public-pages.mjs
git diff -- index.html sitemap.xml jobs time-bands aircraft resources salaries
```

Homepage chrome and generated landing pages should stay stable when source data has not changed. Expect `data/jobs.json` `generatedAt` to update on every run. A rebuild without the API key can also rewrite a few `data/issue-sources/*.html` hrefs. Do not commit a timestamp-only refresh unless the daily workflow would have committed real listing changes.

Local preview of the static site (any static server from the repo root works):

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080/`. The jobs board needs HTTP so `fetch("/data/jobs.json")` succeeds.

Worker unit tests live in `worker/test/subscribe.test.js`, `worker/test/latest.test.js`, and `worker/test/gate.test.js`. Instagram trigger tests live in `workers/instagram-trigger/test/index.test.js`.

## Working rules for future changes

- **Ask Andrew before pushing anything straight to `main`.** This includes urgent fixes. Work on a branch and open a pull request.
- **Always bump the `jobs.js` version tag when `jobs.js` changes.** In `jobs/index.html`, set `/jobs.js?v=<tag>` to the first 8 characters of `git hash-object jobs.js`, in the same change. Cloudflare and browsers keep the old file for up to 4 hours, and an old script on a new page can leave the board empty. A test in `scripts/combined-launch.test.mjs` fails and prints the right tag if it is missed.
- Keep the product pilots-only and jobs-first.
- Prefer an employer's whole feed over single openings. Never remove jobs because a feed failed.
- Keep every posting unlocked, named, and linked with `Sourced`.
- Preserve footer, nav, homepage intro, featured-card, and newsletter rules above.
- Edit generated pages through the scripts, then rebuild. Do not hand-edit generated HTML and expect it to survive the next refresh.
- `index.html`, `jobs/index.html`, `jobs.js`, `home.js`, `join.js`, `nav.js`, `styles.css`, and `404.html` are hand-maintained.
- If you change `scripts/site-chrome.mjs`, rebuild so generated pages pick up header/footer/signup changes.
- Never commit `.env`, `.dev.vars`, Beehiiv keys, Worker secrets, or analytics tokens. `.gitignore` already covers `.env`, `.env.*`, and `.dev.vars`.
- After UI changes, check desktop and mobile, including `/`, `/jobs/`, `/#join`, and a generated landing page.
- Run `node --test worker/test/*.js workers/instagram-trigger/test/*.js scripts/*.test.mjs` before considering work done.
- For social posts, follow the Social posts section and `.claude/skills/instagram-post/SKILL.md`. Only the `Publish daily Instagram post` workflow publishes. Never publish from a Claude Code session.
