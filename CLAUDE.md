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
- About: `Every posting and employer link is open. No locks. No paywalls. No forced sign-ups.`

## Non-negotiable design and copy rules

These rules apply to homepage and chrome. Tests already lock several of them.

### Footer (every public HTML page)

The footer MUST contain only:

- `/assets/logo-horizontal.svg`
- links `Jobs`, `Time Bands`, `Subscribe`
- credit text `© 2026 Tarmac Time`

Never include `Created by Andrew Brecht`, `LLC`, `®`, or any link to `andrewbrecht.com` or Andrew's personal site anywhere on `tarmactime.com`.

Shared chrome lives in `scripts/site-chrome.mjs` (`footerHtml()`). Hand-maintained pages (`index.html`, `jobs/index.html`, `404.html`) must match.

### Header

- Homepage (`index.html`): text-only wordmark `Tarmac Time` in the top-left. No jet icon.
- Other public pages currently still render `/assets/logo-mark.svg` beside the wordmark via `scripts/site-chrome.mjs` `headerHtml()`, `jobs/index.html`, and `404.html`.
- Nav on every page is exactly `Jobs`, `Time Bands`, `Subscribe`.

### Homepage typography and color

- Fonts (2 max): `Cormorant Garamond` (600, regular/italic) and `Outfit` (400/500). Loaded from Google Fonts in `index.html` and `scripts/site-chrome.mjs`.
- Homepage text colors (3 max): cream `#EFE6D4`, gold `#C9A24A`, black `#0B0B0B` (on gold buttons). See `.home-page` rules in `styles.css`.
- `:root` in `styles.css` also defines `--muted: #cbbfa6` and `--gold-light: #e0bc6c` for the wider site. The homepage creator paragraph currently uses `var(--muted)`.

### Homepage jet intro

Implemented in `index.html`, `home.js`, and `styles.css`.

- Loads on every `/` visit: reload, logo click, and return from `/jobs/`. Logo and footer lockup clicks call `location.reload()`. `pageshow` with `event.persisted` also reloads.
- Intro copy is only `Tarmac Time`. No `Skip intro`. No `Scroll to take off`.
- Holds ~2.5s on the still (`HOLD_MS = 2500` in `home.js`), then plays. Early scroll, wheel, touch, or arrow/space/enter also starts takeoff; continued scrolling speeds the clip up.
- Collapses onto `#home-start` with zero black dead space. After `intro-complete`, the intro is `display: none`. Scroll-up cannot restore the jet.
- The takeoff is a muted inline 60fps H.264 clip in which the jet rolls, lifts off, and flies up out of the frame before the empty runway fades to black. Landscape screens get `/assets/takeoff-1080p.mp4` (3.3s). Portrait screens get `/assets/takeoff-tall.mp4` (3.5s): the full jet across the screen width, with open `#0B0B0B` sky above so it leaves through the top of the screen.
- The matching `-poster.webp` is each clip's first frame, and both share the `.takeoff-media` box so the hand-off never moves the jet. If playback is refused, stalls, or fails to load, or the phone is turned mid-intro, the intro moves on to the jobs.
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
3. What is Tarmac Time? (`#about`)
4. What’s hiring right now (`#featured-jobs`, 6 cards)
5. Newsletter (`#join`)
6. About the creator (`#creator`) — added on `main` after PR #14; photo `/assets/andrew-brecht.webp`, LinkedIn button

`scripts/generate-site.mjs` rewrites only the `<!-- bands:start -->` / `<!-- bands:end -->` and `<!-- jobs:start -->` / `<!-- jobs:end -->` markers. Other homepage sections stay as committed in `index.html`.

### Featured job cards on the homepage

Keep ultra-clean. Show only:

- operator
- role title
- location (only when listed)
- flight-time band
- pay (only when disclosed; `payUnit !== "bonus"`)
- `Sourced` apply link

Never show filler such as `Direct operator listing`, `Pay not listed`, `Base not listed`, or hours lines. `renderHomeJobCard()` in `scripts/generate-site.mjs` is the generator for these cards.

Pinned featured slugs, in order:

1. `pilot-first-officer-emb-120-berry-aviation`
2. `survey-pilot-208-fleet-revolution-geosystems`
3. `gulfstream-g200-sic-jet-linx`
4. `pc-12-bush-pilot-alaska-seaplanes`
5. `pc-24-captain-jet-aviation`
6. `challenger-300-captain-priester-aviation`

If a pinned slug is missing from `data/jobs.json`, the generator fills from remaining jobs until there are 6 cards.

### Newsletter form

- Vertically stacked column. Desktop width is `32rem` (512px) in `styles.css` (`.join-form` and `.home-page .home-jobs-newsletter .join-form`).
- Full-width gold pill button labeled `Join the list`.
- `First name` stays functionally optional: the input is **not** `required`. The label must **not** say `Optional`.
- Email is required.
- Hidden honeypot field: `company`.
- `#join` uses `scroll-margin-top: 5.75rem` so the heading clears the sticky header on mobile.
- Submit posts JSON to the Worker URL in `join.js`: `https://tarmactime-signup.tarmactime.workers.dev/`.

## Current `main` snapshot

Checked on `main` at `dfbf6cf` (`Refresh the public jobs data and sitemap.`):

- `data/jobs.json`: `publicIssueCount` 15, `postingCount` 93, 83 employers, `generatedAt` `2026-12-28T21:45:37.977Z`
- Low-time band currently has 39 postings
- `sitemap.xml` has 30 URLs
- `data/posts.json` is the committed Beehiiv post list fallback (19 posts: 15 public, 4 still inside the 30-day window)
- `data/issue-sources/` holds 15 public issue HTML files used when `BEEHIIV_API_KEY` is unset

These counts change when the daily refresh runs. Do not hard-code them into homepage CTAs.

## Public routes on `main`

Indexable pages in `sitemap.xml` (30):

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
| `/aircraft/<family>/` | generated for families with at least one posting |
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

Aircraft family slugs currently generated: `king-air`, `citation`, `challenger`, `gulfstream`, `pc-12`, `pc-24`, `caravan`, `learjet`, `hawker`, `phenom`, `vision-jet`, `falcon`, `embraer`, `cessna`, `beaver`, `casa`, `dash-8`, `crj`, `boeing`, `sabre`. Family matching lives in `scripts/parse-issue.mjs` (`AIRCRAFT_FAMILIES`).

## `/jobs/` board (current `main`, not yet simplified)

`jobs/index.html` + `jobs.js` load `/data/jobs.json`.

Filters today: Keyword, Time band, Operation, Aircraft family, Seat, State, Pay listed only.

Query params: `q`, `base`, `aircraft_q`, `band`, `op`, `aircraft`, `seat`, `state`, `pay=1`. Band aliases such as `Low Time` normalize to `low-time`.

Cards currently still show:

- `Base not listed` when location and ICAO are empty
- `Pay not listed` when pay is empty
- badge rows (band, operation, aircraft names, seat)
- hours lines
- `Verify on employer site`
- live `N postings` result count

Aircraft-family filter values are currently the raw slugs from `job.aircraftFamilies` (for example `king-air`), not proper-case labels.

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
- Sitemap: `https://tarmactime.com/sitemap.xml` (30 URLs)

### Google Drive analytics setup

- Folder `Tarmac Time`: https://drive.google.com/drive/folders/1UTItSyedZtjdE4-0xjdkGs0JRDP8PHXQ
- Tracker Sheet (`Tarmac Time — Newsletter & Website Tracker`): https://docs.google.com/spreadsheets/d/1zpGhlkPU8oLBwrixTkc2j-M5bLnqZGqY52c45KXAVsg/edit
- Guide Doc (`Tarmac Time — Analytics & Tracking Guide`): https://docs.google.com/document/d/1P44i8yas-kbreLcRMLmButwap9qkr1b2QokZUIk6VXU/edit

Current tracker tabs: `Overview`, `Weekly Log`, `Newsletter Issues`, `Acquisition Sources`, `Website & Search`. There is no `Social Growth` tab yet.

## Open work and next priorities

### Open PR #13

- URL: https://github.com/Andrew-JB6/tarmactime.com/pull/13
- Branch: `cursor/jobs-filter-cleanup-6ee4`
- Status: open, unmerged, waiting for review
- Intent: clean up `/jobs/` filter options
  - proper-case Aircraft Family labels
  - remove the Operation dropdown
  - remove `Contract Pilot` from the Seat dropdown
  - limit the State dropdown to currently open postings

Do not treat PR #13 as landed. `main` still has the Operation dropdown, slug aircraft labels, and a Seat list derived from every `job.seat` value, including `Contract` when present.

### `/jobs/` card simplification (future)

`/jobs/` cards still show `Base not listed`, `Pay not listed`, badges, hours, and `Verify on employer site`, plus live `N postings` counts and the aircraft-family filter. Candidate for the same minimal cleanup done on the homepage in merged PR #14 (`Simplify the homepage around flight-time browsing`).

SEO landing pages generated by `scripts/parse-issue.mjs` `renderJobCard()` still use that fuller card, including `Base not listed` / `Pay not listed`.

### Social growth tracking (future)

Add a `Social Growth` tab to the Google Sheet once Andrew specifies handles (Instagram `@tarmac.time`, LinkedIn, X, and any others).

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
sitemap.xml                Generated; 30 URLs
CNAME                      tarmactime.com
.nojekyll
favicon.ico, favicon-32.png, favicon-512.png
og-thumbnail-1200x630.png
assets/                    Logos, takeoff frames, creator photo
data/jobs.json             Generated public board
data/posts.json            Committed Beehiiv post list fallback
data/issue-sources/        Sanitized HTML for issues older than 30 days
jobs/part-135/             Generated Part 135 landing page
time-bands/                Generated time-band pages
aircraft/                  Generated aircraft-family pages
resources/low-time-business-aviation/
salaries/
scripts/build-public-pages.mjs   Daily/public rebuild entry point
scripts/generate-site.mjs        Writes jobs.json, homepage markers, SEO pages, sitemap
scripts/parse-issue.mjs          Parses issue HTML into jobs and full job cards
scripts/operators.mjs            Groups operators; used during generation, no public /operators/ page
scripts/site-chrome.mjs          Shared header, footer, signup, page shell
scripts/html-utils.mjs           Escape / slug / JSON-LD helpers
scripts/*.test.mjs               Site tests
worker/src/index.js              Signup Worker
worker/wrangler.toml             Worker name tarmactime-signup
worker/test/*.js                 Worker tests (mocked fetch)
.github/workflows/refresh-issues.yml
```

There is no root `package.json`. The site is static HTML/CSS/JS. Node 22 is what GitHub Actions uses.

## Static page generation

Entry point:

```bash
node scripts/build-public-pages.mjs
```

What it does:

1. Fetches `https://tarmactime-signup.tarmactime.workers.dev/posts` and writes `data/posts.json`. If that request fails, it falls back to the committed `data/posts.json`.
2. Treats an issue as public only when it is older than 30 days (`PUBLIC_ISSUE_AGE_MS`).
3. Loads issue bodies:
   - If `BEEHIIV_API_KEY` or `ISSUE_BODIES_JSON` is set, fetches `free_rss_content` (`data.content.free.rss`) from the Beehiiv API. `BEEHIIV_PUBLICATION_ID` defaults to `pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06`.
   - If the API key is missing, rebuilds from `data/issue-sources/`.
4. Calls `generateSite()` in `scripts/generate-site.mjs`, which writes:
   - `data/jobs.json`
   - sanitized `data/issue-sources/<slug>.html`
   - homepage band cards and featured job cards
   - `/time-bands/`, `/aircraft/`, `/jobs/part-135/`, `/resources/low-time-business-aviation/`, `/salaries/`
   - `sitemap.xml`
5. Does **not** write `/archive/`, `/issue/<slug>/`, `/contract-jobs/`, `/operators/`, `/criteria/`, `/issue/`, or `/latest/`.

`scripts/operators.mjs` still groups operators so generation can assert every posting is accounted for. It does not publish an Operators page.

Job fields in `data/jobs.json` include `title`, `employer`, `location`, `state`, `icao`, `band`, `bandLabel`, `operation`, `aircraftFamilies`, `aircraftNames`, `aircraftModel`, `seat`, `hoursText`, `payText`, `payUnit`, `applyUrl`, `applyLabel` (`Sourced`), `slug`, and issue metadata.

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

Live routes still implemented in the Worker include `POST /` (subscribe), `GET /posts`, `GET /latest`, `GET /post/<id>`, and `POST /access`. The public website uses signup and `/posts`. Do not restore public issue pages just because the Worker still has reader endpoints.

Visitor-facing errors stay generic. A filled honeypot returns success and does not call Beehiiv.

## GitHub Actions

Only workflow: `.github/workflows/refresh-issues.yml` (`Refresh public jobs data`).

Triggers:

- cron `15 19 * * *` (daily)
- push to `main` touching the builder scripts, `index.html`, `sitemap.xml`, or the workflow file
- `workflow_dispatch`

Steps:

1. `node --test scripts/build-public-pages.test.mjs scripts/public-html.test.mjs scripts/jobs-board.test.mjs`
2. `node scripts/build-public-pages.mjs` with Actions secrets `BEEHIIV_API_KEY` and `BEEHIIV_PUBLICATION_ID`
3. Commit `index.html sitemap.xml jobs data time-bands aircraft resources salaries` if anything changed, message `Refresh the public jobs data and sitemap.`

Actions needs permission to write to `main`. The workflow CI subset is smaller than the full local test command below.

## Commands and testing

Full local test suite (mocked `fetch`; does not call Beehiiv or subscribe an address):

```bash
node --test worker/test/*.js scripts/*.test.mjs
```

On current `main` this is 66 tests. Last handoff run: 66 passed, 0 failed.

Rebuild:

```bash
node scripts/build-public-pages.mjs
```

Without `BEEHIIV_API_KEY`, the script prints that it is rebuilding from committed HTML.

Idempotent rebuild check:

```bash
node scripts/build-public-pages.mjs
git diff -- index.html sitemap.xml jobs time-bands aircraft resources salaries
```

Homepage chrome and generated landing pages should stay stable when source data has not changed. Expect `data/jobs.json` `generatedAt` to update on every run. A rebuild without the API key can also rewrite a few `data/issue-sources/*.html` hrefs. Do not commit a timestamp-only refresh unless the daily workflow would have committed real listing changes.

Local preview of the static site (any static server from the repo root works):

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080/`. The jobs board needs HTTP so `fetch("/data/jobs.json")` succeeds.

Worker unit tests live in `worker/test/subscribe.test.js`, `worker/test/latest.test.js`, and `worker/test/gate.test.js`.

## Working rules for future changes

- Keep the product pilots-only and jobs-first.
- Keep every posting unlocked, named, and linked with `Sourced`.
- Preserve footer, nav, homepage intro, featured-card, and newsletter rules above.
- Edit generated pages through the scripts, then rebuild. Do not hand-edit generated HTML and expect it to survive the next refresh.
- `index.html`, `jobs/index.html`, `jobs.js`, `home.js`, `join.js`, `nav.js`, `styles.css`, and `404.html` are hand-maintained.
- If you change `scripts/site-chrome.mjs`, rebuild so generated pages pick up header/footer/signup changes.
- Never commit `.env`, `.dev.vars`, Beehiiv keys, Worker secrets, or analytics tokens. `.gitignore` already covers `.env`, `.env.*`, and `.dev.vars`.
- After UI changes, check desktop and mobile, including `/`, `/jobs/`, `/#join`, and a generated landing page.
- Run `node --test worker/test/*.js scripts/*.test.mjs` before considering work done.
