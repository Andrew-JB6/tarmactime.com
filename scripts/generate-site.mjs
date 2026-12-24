import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { escapeHtml, jsonForScript, slugify } from "./html-utils.mjs";
import { decodeEntities, parseIssueHtml, renderJobCard, renderParsedIssue, uniqueJobs, AIRCRAFT_FAMILIES } from "./parse-issue.mjs";
import { groupOperators } from "./operators.mjs";
import { breadcrumbLd, pageHtml, signupHtml, SITE } from "./site-chrome.mjs";
import {
  applyIssueJsonLd,
  applyIssueMarkers,
  extractIssueBody,
  formatIssueDate,
  isPublicIssue,
  normalizePosts,
  sanitizeIssueHtml,
} from "./build-public-pages.mjs";

// Homepage featured cards, kept stable across daily refreshes while each posting is still listed.
const FEATURED_SLUGS = [
  "pilot-first-officer-emb-120-berry-aviation",
  "survey-pilot-208-fleet-revolution-geosystems",
  "gulfstream-g200-sic-jet-linx",
  "pc-12-bush-pilot-alaska-seaplanes",
  "pc-24-captain-jet-aviation",
  "challenger-300-captain-priester-aviation",
];
const HOME_PILL_FAMILIES = ["citation", "pc-12", "caravan", "king-air", "gulfstream", "challenger", "falcon"];

function renderHomeJobCard(job) {
  const location = job.location || "";
  const icao = job.icao && !location.includes(job.icao) ? job.icao : "";
  const loc = [location, icao].filter(Boolean).join(" · ") || "Base not listed";
  const badges = [
    job.bandLabel ? `<span class="badge badge-band">${escapeHtml(job.bandLabel)}</span>` : "",
    job.operation ? `<span class="badge">${escapeHtml(job.operation)}</span>` : "",
    ...(job.aircraftNames || []).map((name) => `<span class="badge">${escapeHtml(name)}</span>`),
  ].filter(Boolean);
  const disclosed = Boolean(job.payText) && job.payUnit !== "bonus";
  const apply = job.applyUrl
    ? `<a class="btn btn-gold home-job-apply" href="${escapeHtml(job.applyUrl)}" target="_blank" rel="noopener noreferrer">Sourced</a>`
    : `<span class="muted">Apply link not listed</span>`;
  return `<article class="job-card home-job-card reveal" data-job="${escapeHtml(job.slug)}">
            <div class="job-card-top">
              <p class="job-employer">${escapeHtml(job.employer)}</p>
              <h3 class="job-title">${escapeHtml(job.title)}</h3>
            </div>
            <p class="job-meta">${escapeHtml(loc)}</p>
            <div class="badge-row">${badges.join("")}</div>
            ${job.hoursText ? `<p class="home-job-hours">${escapeHtml(job.hoursText)}</p>` : ""}
            <div class="home-job-footer">
              <p class="home-job-pay${disclosed ? " is-disclosed" : ""}">${escapeHtml(disclosed ? job.payText : "Direct operator listing")}</p>
              ${apply}
            </div>
          </article>`;
}

function replaceMarked(html, start, end, inner) {
  const startAt = html.indexOf(start);
  const endAt = html.indexOf(end, startAt + start.length);
  if (startAt < 0 || endAt < 0) return html;
  const lineStart = html.lastIndexOf("\n", startAt) + 1;
  const indent = /^[ \t]*$/.test(html.slice(lineStart, startAt)) ? html.slice(lineStart, startAt) : "";
  return html.slice(0, startAt + start.length) + "\n" + indent + inner + "\n" + indent + html.slice(endAt);
}

function addDays(iso, days) {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

export function jobPostingLd(job) {
  const data = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: [job.title, job.employer, job.location, ...(job.requirements || [])].filter(Boolean).join(". "),
    datePosted: job.issueDate,
    validThrough: addDays(job.issueDate, 21),
    hiringOrganization: {
      "@type": "Organization",
      name: job.employer && job.employer !== "Not listed" ? job.employer : "Employer not listed",
    },
    identifier: {
      "@type": "PropertyValue",
      name: "Tarmac Time",
      value: job.slug,
    },
    url: `${SITE}/jobs/`,
    directApply: false,
  };
  if (job.location || job.state) {
    data.jobLocation = {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: job.location || undefined,
        addressRegion: job.state || undefined,
        addressCountry: job.state === "ON" ? "CA" : "US",
      },
    };
  }
  if (job.payMin != null && job.payUnit !== "bonus") {
    data.baseSalary = {
      "@type": "MonetaryAmount",
      currency: "USD",
      value: {
        "@type": "QuantitativeValue",
        minValue: job.payMin,
        maxValue: job.payMax != null ? job.payMax : job.payMin,
        unitText: job.payUnit === "hour" ? "HOUR" : "YEAR",
      },
    };
  }
  return data;
}

export function renderPublicIssuePage(post, parsed, publicSlugs) {
  const dateLabel = formatIssueDate(post.publish_date);
  const body = renderParsedIssue(parsed, post, { dateLabel, publicSlugs });
  const description = post.subtitle || `${post.title}. A public issue of Tarmac Time.`;
  const canonical = `${SITE}/issue/${post.slug}/`;
  const article = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: post.title,
    description,
    datePublished: post.publish_date,
    author: { "@type": "Person", name: "Andrew Brecht" },
    publisher: {
      "@type": "Organization",
      name: "Tarmac Time",
      url: `${SITE}/`,
      logo: { "@type": "ImageObject", url: `${SITE}/favicon-512.png`, width: 512, height: 512 },
    },
    mainEntityOfPage: canonical,
    isAccessibleForFree: true,
  };
  const jobsLd = parsed.jobs.map(jobPostingLd);
  const hero = post.thumbnail_url
    ? `<img class="issue-hero" src="${escapeHtml(post.thumbnail_url)}" alt="" width="1200" height="675" />`
    : "";
  const subtitle = post.subtitle ? `<p class="lede" style="margin-left:0">${escapeHtml(post.subtitle)}</p>` : "";
  return `<!DOCTYPE html>
<html lang="en" data-public-issue="true">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(post.title)} — Tarmac Time</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${canonical}" />
    <meta name="robots" content="index, follow" />
    <meta name="theme-color" content="#0B0B0B" />
    <meta name="color-scheme" content="dark" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="/favicon-512.png" type="image/png" sizes="512x512" />
    <link rel="apple-touch-icon" href="/favicon-512.png" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Tarmac Time" />
    <meta property="og:title" content="${escapeHtml(post.title)} — Tarmac Time" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${escapeHtml(post.thumbnail_url || `${SITE}/og-thumbnail-1200x630.png`)}" />
    <meta property="article:published_time" content="${escapeHtml(post.publish_date)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(post.title)} — Tarmac Time" />
    <meta name="twitter:image" content="${escapeHtml(post.thumbnail_url || `${SITE}/og-thumbnail-1200x630.png`)}" />
    <script type="application/ld+json">
${jsonForScript(article)}
    </script>
    <script type="application/ld+json">
${jsonForScript(breadcrumbLd([
    { name: "Home", url: `${SITE}/` },
    { name: post.title, url: canonical },
  ]))}
    </script>
    ${jobsLd.length ? `<script type="application/ld+json">\n${jsonForScript(jobsLd)}\n    </script>` : ""}
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;1,600&family=Outfit:wght@400;500&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <a class="nav-brand" href="/" aria-label="Tarmac Time home">
          <img class="nav-mark" src="/assets/logo-mark.svg" width="44" height="44" alt="" />
          <span class="nav-wordmark">Tarmac Time</span>
        </a>
        <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
        <nav class="site-nav" id="site-nav" aria-label="Primary">
          <a href="/jobs/">Jobs</a>
          <a href="/time-bands/">Time Bands</a>
          <a href="/#join">Subscribe</a>
        </nav>
      </div>
    </header>
    <main id="main" class="issue-page">
      <p class="kicker"><time datetime="${escapeHtml(post.publish_date)}">${escapeHtml(dateLabel)}</time></p>
      <h1>${escapeHtml(post.title)}</h1>
      ${subtitle}
      ${hero}
      <p class="muted">This public issue is more than 30 days old. Job listings may have closed. Verify every role on the employer site.</p>
      <div class="issue-body">
${body}
      </div>
${signupHtml({ title: "Get the next issue", lede: "This issue is open. Join the list and the next one comes to you." })}
    </main>
    <footer class="site-footer">
      <div class="site-footer-inner">
        <a class="footer-lockup" href="/" aria-label="Tarmac Time home">
          <img src="/assets/logo-horizontal.svg" width="360" height="108" alt="Tarmac Time, business aviation careers" />
        </a>
        <nav class="footer-links" aria-label="Footer">
          <a href="/jobs/">Jobs</a>
          <a href="/time-bands/">Time Bands</a>
          <a href="/#join">Subscribe</a>
        </nav>
        <p class="credit">© 2026 Tarmac Time</p>
      </div>
    </footer>
    <script src="/join.js" defer></script>
    <script src="/nav.js" defer></script>
  </body>
</html>
`;
}

function jobCards(jobs, limit) {
  return jobs.slice(0, limit).map((job) => renderJobCard(job)).join("\n");
}

async function writePage(root, rel, html) {
  const file = path.join(root, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, html);
}

function landing(title, description, canonical, current, main, crumbs) {
  return pageHtml({
    title,
    description,
    canonical,
    current,
    jsonLd: [breadcrumbLd(crumbs)],
    main,
    includeJoin: true,
  });
}

export async function generateSite(root, posts, bodies, now = Date.now()) {
  const usable = normalizePosts(posts);
  const open = usable.filter((post) => isPublicIssue(post, now));
  const publicSlugs = new Set(open.map((post) => post.slug));
  const parsedIssues = [];
  const allJobs = [];

  for (const post of open) {
    const raw = bodies[post.id] || "";
    const clean = sanitizeIssueHtml(raw, publicSlugs);
    await mkdir(path.join(root, "data", "issue-sources"), { recursive: true });
    await writeFile(path.join(root, "data", "issue-sources", `${post.slug}.html`), clean);
    const parsed = parseIssueHtml(clean, post);
    parsedIssues.push({ post, parsed, clean });
    allJobs.push(...parsed.jobs);
  }

  const jobs = uniqueJobs(allJobs);
  const payload = {
    generatedAt: new Date(now).toISOString(),
    publicIssueCount: open.length,
    postingCount: jobs.length,
    jobs,
  };
  await mkdir(path.join(root, "data"), { recursive: true });
  await writeFile(path.join(root, "data", "jobs.json"), JSON.stringify(payload, null, 2) + "\n");

  const indexPath = path.join(root, "index.html");
  let indexHtml = await readFile(indexPath, "utf8");

  const featured = FEATURED_SLUGS.map((slug) => jobs.find((job) => job.slug === slug)).filter(Boolean);
  for (const job of jobs) {
    if (featured.length >= 6) break;
    if (!featured.includes(job)) featured.push(job);
  }
  indexHtml = replaceMarked(
    indexHtml,
    "<!-- jobs:start -->",
    "<!-- jobs:end -->",
    featured.slice(0, 6).map((job) => renderHomeJobCard(job)).join("\n          ")
  );
  const employers = groupOperators(jobs).operators.length;
  const lowTime = jobs.filter((job) => job.band === "low-time").length;
  const disclosed = jobs.filter((job) => job.payText && job.payUnit !== "bonus").length;
  indexHtml = replaceMarked(
    indexHtml,
    "<!-- stats:start -->",
    "<!-- stats:end -->",
    [
      `<div class="kpi" role="listitem"><strong data-count="${jobs.length}">${jobs.length}</strong><span>Open roles</span></div>`,
      `<div class="kpi" role="listitem"><strong data-count="${employers}">${employers}</strong><span>Employers</span></div>`,
      `<div class="kpi" role="listitem"><strong data-count="${lowTime}">${lowTime}</strong><span>Low-time roles</span></div>`,
      `<div class="kpi" role="listitem"><strong data-count="${disclosed}">${disclosed}</strong><span>With disclosed pay</span></div>`,
    ].join("\n          ")
  );
  indexHtml = indexHtml
    .replace(/(href="\/jobs\/"[^>]*>Browse )\d+( open roles<)/, `$1${jobs.length}$2`)
    .replace(/(href="\/jobs\/\?band=Low%20Time"[^>]*>Low-time roles \()\d+(\)<)/, `$1${lowTime}$2`)
    .replace(/(Browse all )\d+( roles)/, `$1${jobs.length}$2`)
    .replace(/(View all )\d+( pilot jobs)/, `$1${jobs.length}$2`);
  const familyCounts = new Map();
  for (const job of jobs) {
    for (const slug of job.aircraftFamilies || []) {
      familyCounts.set(slug, (familyCounts.get(slug) || 0) + 1);
    }
  }
  const rankedFamilies = [...familyCounts.entries()].sort((a, b) => b[1] - a[1]);
  const topFamilies = rankedFamilies.slice(0, 6);
  // Keep the homepage's hand-picked pill row (it includes Challenger and Falcon) while those families still have postings.
  const pillFamilies = HOME_PILL_FAMILIES.filter((slug) => familyCounts.has(slug)).map((slug) => [slug, familyCounts.get(slug)]);
  if (!pillFamilies.length) pillFamilies.push(...topFamilies);
  const pills = pillFamilies
    .map(([slug, count]) => {
      const family = AIRCRAFT_FAMILIES.find((item) => item.slug === slug);
      return `<a class="pill" href="/aircraft/${slug}/">${escapeHtml(family ? family.name : slug)} <span>${count}</span></a>`;
    })
    .join("\n          ");
  indexHtml = replaceMarked(indexHtml, "<!-- aircraft:start -->", "<!-- aircraft:end -->", pills);
  const bandCopy = {
    "low-time": {
      hours: "200–1,000 hours",
      copy: "Instruction, survey, SIC, and first turbine seats for pilots building hours.",
    },
    "middle-time": {
      hours: "1,001–2,000 hours",
      copy: "Multi-engine, turbine SIC, and growing-hours flight department roles.",
    },
    "high-time": {
      hours: "2,001+ hours",
      copy: "Captain, PIC, type-rated, and senior corporate or charter seats.",
    },
  };
  const bandCards = ["low-time", "middle-time", "high-time"]
    .map((slug) => {
      const count = jobs.filter((job) => job.band === slug).length;
      const label = slug === "low-time" ? "Low Time" : slug === "middle-time" ? "Middle Time" : "High Time";
      const meta = bandCopy[slug];
      return `<a class="glass-card home-band-card reveal" href="/time-bands/${slug}/">
            <span class="band-kicker">${meta.hours}</span>
            <h3>${label}</h3>
            <p class="glass-meta"><strong>${count}</strong> open roles</p>
            <p>${meta.copy}</p>
          </a>`;
    })
    .join("\n          ");
  indexHtml = replaceMarked(indexHtml, "<!-- bands:start -->", "<!-- bands:end -->", bandCards);
  const bento = topFamilies
    .map(([slug, count]) => {
      const family = AIRCRAFT_FAMILIES.find((item) => item.slug === slug);
      const name = family ? family.name : slug;
      return `<a class="glass-card reveal" href="/aircraft/${slug}/"><h3>${escapeHtml(name)}</h3><p class="glass-meta"><strong>${count}</strong> public postings</p></a>`;
    })
    .join("\n          ");
  indexHtml = replaceMarked(indexHtml, "<!-- aircraft-bento:start -->", "<!-- aircraft-bento:end -->", bento);
  await writeFile(indexPath, indexHtml);

  const crumbsHome = { name: "Home", url: `${SITE}/` };

  const bands = [
    { slug: "low-time", name: "Low Time", hours: "200–1,000 hours", copy: "Low-time listings are the seats written for pilots who are still building hours: instruction, pipeline, SIC, and first turbine roles when the employer says the minimums fit." },
    { slug: "middle-time", name: "Middle Time", hours: "1,001–2,000 hours", copy: "Middle-time listings usually ask for more multi-engine or turbine time. Type ratings may be preferred. Read the employer requirements before you apply." },
    { slug: "high-time", name: "High Time", hours: "2,001+ hours", copy: "High-time listings are the captain, PIC, and senior operator seats. Many ask for ATP, type time, or both. Confirm currency and medical class on the original listing." },
  ];

  await writePage(
    root,
    "time-bands/index.html",
    landing(
      "Pilot Job Time Bands — Tarmac Time",
      "Tarmac Time groups business aviation jobs into Low Time, Middle Time, and High Time using the hours the employer requires.",
      `${SITE}/time-bands/`,
      "bands",
      `      <section class="page-hero">
        <p class="kicker">Flight experience</p>
        <h1>Time bands</h1>
        <p class="lede" style="margin-left:0">Tarmac Time uses three bands so a pilot can skip seats that ask for hours they do not yet have.</p>
        <div class="card-grid">
          ${bands.map((band) => `<article class="panel"><h2>${band.name}</h2><p>${band.hours}</p><p>${band.copy}</p><p><a href="/time-bands/${band.slug}/">${band.name} jobs</a></p></article>`).join("")}
        </div>
      </section>`,
      [crumbsHome, { name: "Time bands", url: `${SITE}/time-bands/` }]
    )
  );

  for (const band of bands) {
    const matches = jobs.filter((job) => job.band === band.slug);
    await writePage(
      root,
      `time-bands/${band.slug}/index.html`,
      landing(
        `${band.name} Pilot Jobs — Tarmac Time`,
        `${band.name} business aviation jobs with named employers and direct Sourced apply links. ${band.hours}.`,
        `${SITE}/time-bands/${band.slug}/`,
        "bands",
        `      <section class="page-hero">
          <p class="kicker">${escapeHtml(band.hours)}</p>
          <h1>${escapeHtml(band.name)} jobs</h1>
          <p class="lede" style="margin-left:0">${escapeHtml(band.copy)}</p>
          <p class="muted">${matches.length} posting${matches.length === 1 ? "" : "s"} on the board. Verify each role on the employer site.</p>
          <div class="job-grid">${jobCards(matches, 50) || "<p>No public postings in this band yet.</p>"}</div>
          <p><a href="/jobs/?band=${band.slug}">Filter the job board</a></p>
        </section>`,
        [crumbsHome, { name: "Time bands", url: `${SITE}/time-bands/` }, { name: band.name, url: `${SITE}/time-bands/${band.slug}/` }]
      )
    );
  }

  const part135 = jobs.filter((job) => job.operation === "Part 135");
  if (part135.length) {
    await writePage(
      root,
      "jobs/part-135/index.html",
      landing(
        "Part 135 Pilot Jobs — Tarmac Time",
        "Public Tarmac Time listings that name a Part 135 operation.",
        `${SITE}/jobs/part-135/`,
        "jobs",
        `      <section class="page-hero">
          <p class="kicker">Operation type</p>
          <h1>Part 135 jobs</h1>
          <p class="lede" style="margin-left:0">These public listings mention a Part 135 operation. Other jobs may be Part 135 without saying so. Check the employer page.</p>
          <div class="job-grid">${jobCards(part135, 50)}</div>
        </section>`,
        [crumbsHome, { name: "Jobs", url: `${SITE}/jobs/` }, { name: "Part 135", url: `${SITE}/jobs/part-135/` }]
      )
    );
  }

  const aircraftPages = [];
  for (const family of AIRCRAFT_FAMILIES) {
    const matches = jobs.filter((job) => (job.aircraftFamilies || []).includes(family.slug));
    if (!matches.length) continue;
    aircraftPages.push({ ...family, count: matches.length });
    await writePage(
      root,
      `aircraft/${family.slug}/index.html`,
      landing(
        `${family.name} Pilot Jobs — Tarmac Time`,
        `${family.name} pilot jobs with named employers and direct Sourced apply links.`,
        `${SITE}/aircraft/${family.slug}/`,
        "jobs",
        `      <section class="page-hero">
          <p class="kicker">Aircraft</p>
          <h1>${escapeHtml(family.name)} jobs</h1>
          <p class="lede" style="margin-left:0">${matches.length} public posting${matches.length === 1 ? "" : "s"} mention${matches.length === 1 ? "s" : ""} ${escapeHtml(family.name)}. Verify on the employer site.</p>
          <div class="job-grid">${jobCards(matches, 50)}</div>
          <p><a href="/aircraft/">All aircraft pages</a> · <a href="/jobs/?aircraft=${family.slug}">Filter the board</a></p>
        </section>`,
        [crumbsHome, { name: "Aircraft", url: `${SITE}/aircraft/` }, { name: family.name, url: `${SITE}/aircraft/${family.slug}/` }]
      )
    );
  }

  if (aircraftPages.length >= 2) {
    await writePage(
      root,
      "aircraft/index.html",
      landing(
        "Business Aviation Jobs by Aircraft — Tarmac Time",
        "Aircraft pages generated only from real Tarmac Time pilot job listings.",
        `${SITE}/aircraft/`,
        "jobs",
        `      <section class="page-hero">
          <p class="kicker">Aircraft families</p>
          <h1>Jobs by aircraft</h1>
          <p class="lede" style="margin-left:0">Each page exists because at least one public listing named that aircraft family.</p>
          <div class="card-grid">
            ${aircraftPages.map((family) => `<article class="panel"><h2><a href="/aircraft/${family.slug}/">${escapeHtml(family.name)}</a></h2><p>${family.count} posting${family.count === 1 ? "" : "s"}</p></article>`).join("")}
          </div>
        </section>`,
        [crumbsHome, { name: "Aircraft", url: `${SITE}/aircraft/` }]
      )
    );
  }

  await writePage(
    root,
    "resources/low-time-business-aviation/index.html",
    pageHtml({
      title: "Breaking Into Business Aviation as a Low-Time Pilot — Tarmac Time",
      description: "A practical guide to reading low-time business aviation listings, time bands, and Sourced employer links.",
      canonical: `${SITE}/resources/low-time-business-aviation/`,
      ogType: "article",
      jsonLd: [
        breadcrumbLd([
          crumbsHome,
          { name: "Low-time guide", url: `${SITE}/resources/low-time-business-aviation/` },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: "Breaking Into Business Aviation as a Low-Time Pilot",
          author: { "@type": "Person", name: "Andrew Brecht" },
          publisher: { "@type": "Organization", name: "Tarmac Time" },
        },
      ],
      main: `      <article class="page-hero prose">
        <p class="kicker">Evergreen guide</p>
        <h1>Low-time business aviation</h1>
        <p>Business aviation hiring is easier to read when the listing is honest about hours, the seat, and the operator. Tarmac Time groups public jobs by the experience the employer requires, then sends you to the original page.</p>
        <h2>Start with the band that matches your logbook</h2>
        <p>Low Time on Tarmac Time means 200–1,000 hours. That band often includes flight instruction, pipeline patrol, and some SIC seats. Read the hours line before the aircraft name. A King Air or jet title can still be a low-time listing if the employer’s minimums fit.</p>
        <p><a href="/time-bands/low-time/">See current public low-time postings</a>.</p>
        <h2>Use the employer page, not a rumor</h2>
        <p>Every public card names the operator when the listing named it, and the Sourced button opens the original listing. If pay, rotation, or Part 91 versus Part 135 is missing, the card says so or leaves the field off. Do not treat any listing as proof the seat is still open.</p>
        <h2>Build the hours the listing actually asks for</h2>
        <p>Instruction, survey, and SIC roles are common first steps because the published minimums are lower. Keep the certificates the listing names — commercial, instrument, CFI, multi-engine — current, and apply on the employer site.</p>
${signupHtml({ title: "Get new openings by email", lede: "New pilot openings arrive every other week with named employers and direct Sourced links." })}
      </article>`,
      includeJoin: true,
    })
  );

  const paid = jobs.filter((job) => job.payText && job.payUnit !== "bonus");
  const salaryRows = paid
    .map(
      (job) => `<tr>
        <td>${escapeHtml(job.title)}</td>
        <td>${escapeHtml(job.employer)}</td>
        <td>${escapeHtml(job.payText)}</td>
        <td>${escapeHtml(formatIssueDate(job.issueDate))}</td>
      </tr>`
    )
    .join("\n");
  await writePage(
    root,
    "salaries/index.html",
    landing(
      "Disclosed Pilot Pay — Tarmac Time",
      "A table of pay figures that employers disclosed in Tarmac Time pilot job listings. No averages are invented.",
      `${SITE}/salaries/`,
      "",
      `      <section class="page-hero">
        <p class="kicker">Transparency</p>
        <h1>Disclosed pay</h1>
        <p class="lede" style="margin-left:0">${paid.length} public posting${paid.length === 1 ? "" : "s"} stated a salary or hourly rate. Sign-on bonuses are left out of this table. These figures are copied from the employer listing and may be stale. Verify on the employer site.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Role</th><th>Employer</th><th>Pay as listed</th><th>Date listed</th></tr></thead>
            <tbody>
              ${salaryRows || "<tr><td colspan=5>No disclosed salary figures in the current public issues.</td></tr>"}
            </tbody>
          </table>
        </div>
      </section>`,
      [crumbsHome, { name: "Disclosed pay", url: `${SITE}/salaries/` }]
    )
  );

  const directory = groupOperators(jobs);
  const listed = directory.operators.reduce((sum, operator) => sum + operator.count, 0);
  if (listed + directory.unnamed !== jobs.length) {
    throw new Error(`Operator directory covers ${listed + directory.unnamed} of ${jobs.length} postings.`);
  }
  const lastmod = usable.length ? usable[0].publish_date.slice(0, 10) : "";
  const urls = [
    `${SITE}/`,
    `${SITE}/jobs/`,
    `${SITE}/time-bands/`,
    `${SITE}/time-bands/low-time/`,
    `${SITE}/time-bands/middle-time/`,
    `${SITE}/time-bands/high-time/`,
    `${SITE}/resources/low-time-business-aviation/`,
    `${SITE}/salaries/`,
  ];
  if (part135.length) urls.push(`${SITE}/jobs/part-135/`);
  if (aircraftPages.length >= 2) urls.push(`${SITE}/aircraft/`);
  for (const family of aircraftPages) urls.push(`${SITE}/aircraft/${family.slug}/`);
  const uniqueUrls = [...new Set(urls)];
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    uniqueUrls
      .map((loc) => `  <url>\n    <loc>${loc}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n  </url>\n`)
      .join("") +
    `</urlset>\n`;
  await writeFile(path.join(root, "sitemap.xml"), sitemap);

  return { open: open.length, jobs: jobs.length, aircraft: aircraftPages.length, paid: paid.length, operators: directory.operators.length };
}

export async function loadOfflinePosts(root) {
  try {
    const stored = JSON.parse(await readFile(path.join(root, "data", "posts.json"), "utf8"));
    if (Array.isArray(stored) && stored.length) return stored;
  } catch {
    // Fall back to the homepage list below if the stored list is missing.
  }
  const archive = await readFile(path.join(root, "index.html"), "utf8");
  const posts = [];
  // The visible list shows a day only. The JSON-LD next to it keeps the exact publication time.
  const listLd = archive.match(/id="issue-list-jsonld">([\s\S]*?)<\/script>/);
  const listed = listLd ? JSON.parse(listLd[1]).itemListElement || [] : [];
  const exactDates = new Map(
    listed.map(({ item }) => [`${item.name}|${formatIssueDate(item.datePublished)}`, item.datePublished])
  );
  const re = /<a class="issue-link" href="([^"]+)" data-id="([^"]+)"[^>]*>[\s\S]*?<span class="issue-date">([^<]*)<\/span>\s*<span class="issue-title">([^<]*)<\/span>(?:\s*<span class="issue-sub">([^<]*)<\/span>)?/g;
  let match;
  while ((match = re.exec(archive))) {
    const href = match[1];
    const slugMatch = href.match(/^\/issue\/([a-z0-9-]+)\/$/);
    const title = decodeEntities(match[4]);
    posts.push({
      id: match[2],
      title,
      subtitle: decodeEntities(match[5] || ""),
      publish_date: exactDates.get(`${title}|${match[3]}`) || new Date(`${match[3]} 12:00 GMT-0700`).toISOString(),
      slug: slugMatch ? slugMatch[1] : "",
      thumbnail_url: (match[0].match(/src="(https:[^"]+)"/) || [])[1] || "",
    });
  }
  return posts;
}

export async function loadOfflineBodies(root, posts) {
  const bodies = {};
  for (const post of posts) {
    if (!post.slug) continue;
    const sourcePath = path.join(root, "data", "issue-sources", `${post.slug}.html`);
    try {
      const stored = await readFile(sourcePath, "utf8");
      if (stored.trim()) {
        bodies[post.id] = stored;
        continue;
      }
    } catch {
      // First offline rebuild uses the committed public page.
    }
    try {
      const html = await readFile(path.join(root, "issue", post.slug, "index.html"), "utf8");
      const body = html.match(/<div class="issue-body">([\s\S]*?)<\/div>/);
      const extracted = body ? body[1] : extractIssueBody(html);
      if (extracted.includes("job-card") && !extracted.includes("|")) {
        throw new Error("Parsed issue page has no stored source HTML for " + post.slug);
      }
      bodies[post.id] = extracted;
    } catch (error) {
      if (error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return bodies;
}
