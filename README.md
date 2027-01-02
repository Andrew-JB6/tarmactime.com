# Tarmac Time

The site for [Tarmac Time](https://tarmactime.com), a free pilot job board for business aviation with an optional email list sent every Tuesday.

The page is static HTML and CSS. GitHub Pages serves it from the root of `main`. Joining the list posts to a Cloudflare Worker, which creates the beehiiv subscription. The API key and publication id are Worker secrets and are not in this repository.

## Worker URL

The form reads one constant at the top of `join.js`:

```javascript
var SIGNUP_ENDPOINT = "https://tarmactime-signup.YOUR-SUBDOMAIN.workers.dev/";
```

After `wrangler deploy`, replace `YOUR-SUBDOMAIN` with the workers.dev subdomain it prints.

## GitHub Pages

In the repository on GitHub, open Settings, then Pages.

- Source: Deploy from a branch
- Branch: `main`
- Folder: `/` (root)

`CNAME` sets the custom domain to `tarmactime.com`. After the DNS records below exist, turn on Enforce HTTPS.

## Worker

From the `worker` directory:

```bash
npx wrangler deploy
npx wrangler secret put BEEHIIV_API_KEY
npx wrangler secret put BEEHIIV_PUBLICATION_ID
```

The worker name in `worker/wrangler.toml` is `tarmactime-signup`. When the publication id prompt appears, enter:

```text
pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06
```

`BEEHIIV_API_KEY` is a beehiiv key that can create subscriptions. Do not commit either value.

The worker sends `reactivate_existing: false`, `send_welcome_email: true`, `utm_source: tarmactime.com`, and `referring_site: https://tarmactime.com`. A first name is sent as `custom_fields: [{ name: "first_name", value }]`. A filled honeypot is ignored. Visitors see a short generic error, not beehiiv’s own message.

Browsers may call the worker only from `https://tarmactime.com` and `https://www.tarmactime.com`.

## DNS

These records belong at the DNS host. Nothing in this repository changes DNS.

Apex `A` records, all four:

- `185.199.108.153`
- `185.199.109.153`
- `185.199.110.153`
- `185.199.111.153`

`www` is a `CNAME` to `andrew-jb6.github.io`.

## Search

The homepage, `/jobs/`, time-band, aircraft, and resource pages are public. Past issues (`/archive/` and the public `/issue/<slug>/` pages), `/contract-jobs/`, `/operators/`, and `/criteria/` have been removed. An issue published more than 30 days ago is still parsed for its job listings, but no public issue page is written. The unlinked `/issue/` subscriber reader and the `/latest/` shortcut have also been removed, along with `gate.js`, which only the reader used. The homepage leads with pilot jobs and an Open positions link, then browse-by-flight-time cards, a "What is Tarmac Time?" overview, a short featured-jobs preview, and an optional email signup. Search and filters live on `/jobs/`.

`scripts/build-public-pages.mjs` reads the public list at `https://tarmactime-signup.tarmactime.workers.dev/posts` and saves it to `data/posts.json`, which stands in for that list if the request fails. That list does not include issue bodies. For each issue older than 30 days, the script asks the beehiiv API for `free_rss_content` (`data.content.free.rss`). If the API key is missing, the script rebuilds from the issue HTML committed in `data/issue-sources/`. It writes `data/jobs.json`, the SEO landing pages, and `sitemap.xml`. It does not write `/archive/`, `/issue/<slug>/`, `/contract-jobs/`, `/operators/`, or `/criteria/`, and it never writes `/issue/` or `/latest/`.

The API key is `BEEHIIV_API_KEY`, the same key already stored as a Worker secret. Add it as a repository Actions secret so the daily job can keep publishing issues as they age past 30 days. `BEEHIIV_PUBLICATION_ID` is optional; if it is unset the script uses `pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06`.

GitHub Actions runs that script every day, and when `main` changes the script or those pages. The workflow commits the result to `main`. In the repository settings, Actions needs permission to write to `main`. You can also run the workflow by hand from the Actions tab.

`robots.txt` keeps the GitHub Pages content-signal comments, allows crawling, and names `https://tarmactime.com/sitemap.xml`.

## How jobs come and go

Nothing here uses AI, so the daily refresh costs no tokens.

- **New jobs** come from the newsletter. Write each one as `Title — Employer · City, ST (KXXX). 1,500 TT, ATP. Starting base $124,000. · Apply`, with "Apply" or "View job" linked, or in the older `Title | Employer | City` layout. Jobs under "Beyond the Cockpit" are left off the pilot board.
- **The delay** before an issue's jobs reach the board is `ISSUE_DELAY_DAYS` in `.github/workflows/refresh-issues.yml`. It is 0, so jobs post at the next daily refresh. Mentions of 30 days above describe the script's default when that setting is absent.
- **Closed jobs** come down after the employer's page or ATS API says so on two separate days. A feed job comes down on the first successful refresh that no longer lists it. A one-off that cannot be reliably verified open for 14 days comes down. UNKNOWN never removes a job by itself inside that window. A failed feed never takes its jobs down. The limits are at the top of `scripts/job-status.mjs`, and the last answer for each job is in `data/job-status.json`.
- **Missing hours or location**: when the newsletter gives neither a flight-time heading nor hours, or no location, `scripts/employer-facts.mjs` reads them from the employer's posting and keeps them in `data/job-status.json`. A job whose hours still cannot be read stays on `/jobs/` with no band, and the workflow run shows a warning that names it.
- **If the newsletter layout changes** and an issue's jobs cannot be read, the workflow run fails and names the issue, and GitHub notifies the owner.

## Test

```bash
node --test worker/test/*.js workers/instagram-trigger/test/*.js scripts/*.test.mjs
```

The tests mock `fetch`. They do not call beehiiv and do not subscribe an address.

## What’s on the page

Each issue carries three things:

- Business Aviation Update
- Pilot Jobs, sorted by low, middle, and high time
- Beyond the Cockpit
