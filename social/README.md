# Social job-post kit

Builds the approved v2 Instagram/LinkedIn job card (1080×1350) and captions from `data/jobs.json`. `make-post.mjs` never publishes. The daily Instagram workflow does, through `publish.mjs`: see [PUBLISHING.md](PUBLISHING.md).

## Dependency

Rendering needs **Google Chrome or Chromium** on `PATH` (or `CHROME_PATH`). The script screenshots the HTML card with headless Chrome, the same approach as the approved renderer.

Optional: `ffmpeg` (or Python Pillow) downsamples a 2× screenshot to 1080×1350 for a sharper card. Without either, Chrome is asked for a 1× 1080×1350 PNG.

There is no root `package.json`. Do not add Playwright unless Chrome is unavailable.

## Commands

```bash
# Next unposted open job, newest first
node social/make-post.mjs

# One job by id or slug
node social/make-post.mjs --id captain-citation-xls-jet-linx

# After Andrew publishes, record it so it is never picked again
node social/make-post.mjs --log --id captain-citation-xls-jet-linx
```

Output lands in `social/out/<date>-<slug>.png`, `<date>-<slug>-instagram.txt`, and `<date>-<slug>-linkedin.md`. Those generated files are gitignored. Committed examples live in `social/samples/`.

The apply link is re-checked with `scripts/job-status.mjs` on the day of posting. A **closed** result stops the run. An **unknown** result (common on JavaScript careers pages) prints a warning; open the employer URL and confirm the listing before publishing.

## Photos

Family photos in `social/photos/` match `aircraftFamilies` slugs in `data/jobs.json`:

| File | Aircraft |
| --- | --- |
| `caravan.jpg` | Cessna Caravan amphibian |
| `gulfstream.jpg` | Gulfstream G650 |
| `challenger.jpg` | Challenger 300 |
| `citation.jpg` | Citation XLS |
| `pc-12.jpg` | Pilatus PC-12 |
| `hondajet.jpg` | HondaJet |
| `global.jpg` | Bombardier Global |
| `fallback.jpg` | Generic night ramp, used when a family has no photo |

Families with no dedicated photo yet: `king-air`, `pc-24`, `learjet`, `hawker`, `phenom`, `vision-jet`, `falcon`, `embraer`, `cessna`, `beaver`, `casa`, `dash-8`, `crj`, `boeing`, `sabre`. Jobs with an empty `aircraftFamilies` list also use `fallback.jpg`.

## Card rules

Match the approved Jet Linx card: photo fade, `Employer · City, ST`, sentence-case title, gold pay line only when pay is disclosed, one or two detail lines, gold `TARMACTIME.COM` wordmark. No Sourced tag, pills, icons, or frame.

## Posted log

`social/posted.json` records jobs already published so the picker never repeats one. Automated posts also carry `results` with the Instagram post ID and link. Seeded with the Dec 22–25, 2026 posts.
