import { createHash } from "node:crypto";
import { access, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { escapeHtml, jsonForScript, slugify } from "./html-utils.mjs";
import { decodeEntities, parseIssueHtml, renderJobCard, renderParsedIssue, uniqueJobs, AIRCRAFT_FAMILIES, BANDS, bandForHours, jobPagePath, sourcedJob } from "./parse-issue.mjs";
import {
  CONFIRMED_GRACE_DAYS,
  UNCONFIRMED_DAYS,
  isListed,
  readStatus,
  refreshStatus,
  statusKey,
  writeStatus,
} from "./job-status.mjs";
import { groupOperators } from "./operators.mjs";
import { applyEmployerFacts, refreshFacts } from "./employer-facts.mjs";
import { mergeFeedJobs, missingFromSuccessfulFeed, readFeedCacheFile, readFeedConfig, readFeedJobs } from "./job-feeds.mjs";
import { breadcrumbLd, footerHtml, pageHtml, signupHtml, SITE } from "./site-chrome.mjs";
import {
  applyIssueJsonLd,
  applyIssueMarkers,
  extractIssueBody,
  formatIssueDate,
  isPublicIssue,
  normalizePosts,
  sanitizeIssueHtml,
} from "./build-public-pages.mjs";

const EMPTY_GRID = `<p>No open postings here right now. <a href="/jobs/">See every open job</a>.</p>`;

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

function listingBlob(job) {
  return [job.title, job.location, job.hoursText, job.notes, ...(job.requirements || [])].filter(Boolean).join(" ");
}

export function jobDatePosted(job) {
  // The employer's own date, when the posting states one.
  if (job.postedDate) return job.postedDate;
  const dates = [job.issueDate, ...((job.alsoListedIn || []).map((item) => item.date))].filter(Boolean);
  dates.sort((a, b) => Date.parse(a) - Date.parse(b));
  return dates[0] || job.issueDate || "";
}

export function jobValidThrough(job, entry) {
  // An employer feed that still lists the job confirms it too.
  const seen = [entry && (entry.lastVerifiedOpen || entry.lastOpen), job.feedSeen].filter(Boolean).sort().pop();
  if (seen) return addDays(seen, CONFIRMED_GRACE_DAYS);
  if (job.issueDate) return addDays(job.issueDate, UNCONFIRMED_DAYS);
  return "";
}

export function jobEmploymentType(job) {
  const blob = listingBlob(job);
  if (job.seat === "Contract" || /\bcontract\b/i.test(job.title || "")) return "CONTRACTOR";
  if (/\bpart[- ]time\b/i.test(blob)) return "PART_TIME";
  if (/\bfull[- ]time\b/i.test(blob)) return "FULL_TIME";
  return "FULL_TIME";
}

// The newsletter's own note for a page with an application form and no written posting.
function requirementText(job, item) {
  if (!/^no listing, only an application portal\.?$/i.test(item)) return item;
  const owner = `${job.employer}${/s$/i.test(job.employer) ? "’" : "'s"}`;
  return `Submit your application on ${owner} ${job.title.toLowerCase()} page.`;
}

export function jobDescription(job) {
  const parts = [`${job.title} at ${job.employer}.`];
  if (job.location) parts.push(`Location: ${job.location}.`);
  if (job.bandLabel) parts.push(`Time band: ${job.bandLabel}.`);
  if (job.hoursText) parts.push(/[.!?]$/.test(job.hoursText) ? job.hoursText : `${job.hoursText}.`);
  const requirements = (job.requirements || []).filter((item) => item && item !== job.hoursText && !/^pay not listed$/i.test(item)).map((item) => requirementText(job, item));
  if (requirements.length) parts.push(requirements.join(". ").replace(/\.\s*\./g, ".") + (/\.$/.test(requirements[requirements.length - 1]) ? "" : "."));
  if (job.notes) parts.push(job.notes);
  if (job.payText && job.payUnit !== "bonus") parts.push(`Pay as listed: ${job.payText}.`);
  if (job.operation) parts.push(`Operation: ${job.operation}.`);
  if (job.rotation) parts.push(`Rotation: ${job.rotation}.`);
  parts.push("Apply on the employer site.");
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function isRemoteListing(job) {
  return /\b(remote|telecommute|work from home|anywhere in the (?:u\.?s\.?|united states))\b/i.test(listingBlob(job));
}

function applicantCountry(job) {
  if (job.state === "ON" || /\bcanada\b/i.test(listingBlob(job))) return "CA";
  return "US";
}

// "All Airshare Markets" is what the employer lists, but it is not an address for JobPosting.
export function hasPostalPlace(job) {
  return Boolean(job.state || (job.location && !/^All\b.*\b(?:Markets|Bases|Locations)$/.test(job.location)));
}

// Jobs with no listed place get JobPosting only when the listing itself says the work is remote.
export function jobPostingLd(job, entry) {
  const placed = hasPostalPlace(job);
  const remote = !placed && isRemoteListing(job);
  if (!placed && !remote) return null;
  const page = `${SITE}${jobPagePath(job)}`;
  const data = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: jobDescription(job),
    datePosted: jobDatePosted(job),
    validThrough: jobValidThrough(job, entry),
    employmentType: jobEmploymentType(job),
    hiringOrganization: {
      "@type": "Organization",
      name: job.employer && job.employer !== "Not listed" ? job.employer : "Employer not listed",
    },
    identifier: {
      "@type": "PropertyValue",
      name: "Tarmac Time",
      value: job.slug,
    },
    url: page,
    directApply: false,
  };
  if (remote) {
    data.jobLocationType = "TELECOMMUTE";
    data.applicantLocationRequirements = {
      "@type": "Country",
      name: applicantCountry(job) === "CA" ? "Canada" : "USA",
    };
  } else {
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
  if (!data.validThrough) delete data.validThrough;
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
  const jobsLd = parsed.jobs.map((job) => jobPostingLd(job)).filter(Boolean);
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
${signupHtml()}
    </main>
${footerHtml()}
    <script src="/join.js" defer></script>
    <script src="/nav.js" defer></script>
  </body>
</html>
`;
}

function jobCards(jobs, limit) {
  return jobs.slice(0, limit).map((job) => renderJobCard(job)).join("\n");
}

function relatedLinks(job) {
  const links = [];
  if (job.band === "low-time") links.push(`<a href="/time-bands/low-time/">low time pilot jobs</a>`);
  else if (job.band) links.push(`<a href="/time-bands/${escapeHtml(job.band)}/">${escapeHtml(job.bandLabel || "Time band")} jobs</a>`);
  for (const [index, slug] of (job.aircraftFamilies || []).entries()) {
    const name = (job.aircraftNames || [])[index] || slug;
    links.push(`<a href="/aircraft/${escapeHtml(slug)}/">${escapeHtml(name)} jobs</a>`);
  }
  if (job.payText && job.payUnit !== "bonus") links.push(`<a href="/salaries/">Disclosed pay</a>`);
  if (job.band === "low-time") links.push(`<a href="/resources/low-time-business-aviation/">Low-time guide</a>`);
  return links;
}

function renderJobPage(job, entry) {
  const location = job.location || "";
  const icao = job.icao && !location.includes(job.icao) ? job.icao : "";
  const loc = [location, icao].filter(Boolean).join(" · ");
  const disclosed = Boolean(job.payText) && job.payUnit !== "bonus";
  const canonical = `${SITE}${jobPagePath(job)}`;
  const fullDescription = jobDescription(job);
  const description = fullDescription.length <= 160 ? fullDescription : fullDescription.slice(0, 157).replace(/\s+\S*$/, "") + "…";
  const facts = [];
  if (loc) facts.push(`<p class="job-meta">${escapeHtml(loc)}</p>`);
  if (job.bandLabel) facts.push(`<p class="home-job-band">${escapeHtml(job.bandLabel)}</p>`);
  if (disclosed) facts.push(`<p class="home-job-pay is-disclosed">${escapeHtml(job.payText)}</p>`);
  const details = [];
  if (job.hoursText) details.push(`<p>${escapeHtml(job.hoursText)}</p>`);
  const requirements = (job.requirements || []).filter((item) => item && item !== job.hoursText);
  if (requirements.length) {
    details.push(`<ul>${requirements.map((item) => `<li>${escapeHtml(requirementText(job, item))}</li>`).join("")}</ul>`);
  }
  if (job.notes) details.push(`<p>${escapeHtml(job.notes)}</p>`);
  const apply = job.applyUrl
    ? `<a class="btn btn-gold home-job-apply" href="${escapeHtml(job.applyUrl)}" target="_blank" rel="noopener noreferrer">Sourced</a>`
    : "";
  const related = relatedLinks(job);
  const posting = jobPostingLd(job, entry);
  const jsonLd = [
    breadcrumbLd([
      { name: "Home", url: `${SITE}/` },
      { name: "Jobs", url: `${SITE}/jobs/` },
      { name: job.title, url: canonical },
    ]),
  ];
  if (posting) jsonLd.push(posting);
  return pageHtml({
    title: `${job.title} at ${job.employer} — Tarmac Time`,
    description,
    canonical,
    current: "jobs",
    jsonLd,
    main: `      <article class="page-hero job-page">
        <p class="job-employer">${escapeHtml(job.employer)}</p>
        <h1>${escapeHtml(job.title)}</h1>
        ${facts.join("\n        ")}
        ${details.length ? `<div class="job-page-details">${details.join("\n          ")}</div>` : ""}
        <div class="home-job-footer">
          ${apply}
        </div>
        ${related.length ? `<p class="job-page-related">${related.join(" · ")}</p>` : ""}
        <p><a href="/jobs/">All pilot jobs</a></p>
      </article>
${signupHtml()}`,
    includeJoin: true,
  });
}

async function writeJobsBoard(root, jobs) {
  const boardPath = path.join(root, "jobs", "index.html");
  let html = await readFile(boardPath, "utf8");
  const count = `${jobs.length} posting${jobs.length === 1 ? "" : "s"}`;
  html = html.replace(/<!-- jobs-count:start -->[\s\S]*?<!-- jobs-count:end -->/, `<!-- jobs-count:start -->${count}<!-- jobs-count:end -->`);
  html = replaceMarked(
    html,
    "<!-- jobs-board:start -->",
    "<!-- jobs-board:end -->",
    jobs.map((job) => renderJobCard(job)).join("\n        ") || ""
  );
  html = replaceMarked(html, "<!-- signup:start -->", "<!-- signup:end -->", signupHtml().trim());
  await writeFile(boardPath, html);
}

async function removeStaleJobPages(root, keepSlugs) {
  const jobsRoot = path.join(root, "jobs");
  let entries = [];
  try {
    entries = await readdir(jobsRoot, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === "part-135" || keepSlugs.has(entry.name)) continue;
    const indexPath = path.join(jobsRoot, entry.name, "index.html");
    let html = "";
    try {
      html = await readFile(indexPath, "utf8");
    } catch {
      continue;
    }
    if (!html.includes('class="page-hero job-page"')) continue;
    await rm(path.join(jobsRoot, entry.name), { recursive: true, force: true });
  }
}

function pageHash(html) {
  return createHash("sha256").update(html).digest("hex");
}

async function readLastmodStore(root) {
  try {
    return JSON.parse(await readFile(path.join(root, "data", "page-lastmod.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

// Facts copied from the employer's own listing when the newsletter omitted them.
// data/job-overrides.json is the input. A missing hours or location stays missing.
export async function readJobOverrides(root) {
  try {
    const stored = JSON.parse(await readFile(path.join(root, "data", "job-overrides.json"), "utf8"));
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored.jobs || stored : {};
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

// Openings found outside the newsletter. They join the issue jobs before the link check.
// `closes` is the employer's own last day to apply. The day after it, the opening comes down.
export function stillTaking(entry, now = Date.now()) {
  return !entry.closes || now < Date.parse(`${entry.closes}T00:00:00Z`) + 36 * 3_600_000;
}

export async function readSourcedJobs(root, now = Date.now()) {
  try {
    const stored = JSON.parse(await readFile(path.join(root, "data", "sourced-jobs.json"), "utf8"));
    return (stored.jobs || []).filter((entry) => stillTaking(entry, now)).map(sourcedJob);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export function applyJobOverrides(jobs, overrides = {}) {
  return jobs.map((job) => {
    const extra = overrides[job.slug] || overrides[job.applyUrl] || null;
    if (!extra || typeof extra !== "object") return job;
    const next = { ...job };
    if (!next.hoursText && extra.hoursText) next.hoursText = extra.hoursText;
    if (next.minHours == null && extra.minHours != null) next.minHours = extra.minHours;
    if (!next.location && extra.location) next.location = extra.location;
    if (!next.state && extra.state) next.state = extra.state;
    if (!next.band) {
      const band = bandForHours(next.minHours);
      if (band) {
        next.band = band;
        next.bandLabel = BANDS[band].label;
      }
    }
    return next;
  });
}

async function writeSitemap(root, urls, now) {
  const stored = await readLastmodStore(root);
  const today = new Date(now).toISOString().slice(0, 10);
  const next = {};
  const rows = [];
  for (const loc of urls) {
    const rel = loc.slice(SITE.length).replace(/^\//, "");
    const file = path.join(root, rel.endsWith("/") || rel === "" ? `${rel}index.html` : rel);
    let html = "";
    try {
      html = await readFile(file, "utf8");
    } catch {
      html = loc;
    }
    const hash = pageHash(html);
    const prev = stored[loc];
    const lastmod = prev && prev.hash === hash && prev.lastmod ? prev.lastmod : today;
    next[loc] = { hash, lastmod };
    rows.push(`  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>\n`);
  }
  await mkdir(path.join(root, "data"), { recursive: true });
  await writeFile(path.join(root, "data", "page-lastmod.json"), JSON.stringify(next, null, 2) + "\n");
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    rows.join("") +
    `</urlset>\n`;
  await writeFile(path.join(root, "sitemap.xml"), sitemap);
}

async function writePage(root, rel, html) {
  const file = path.join(root, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, html);
}

async function exists(root, rel) {
  return access(path.join(root, rel)).then(() => true, () => false);
}

// Links labelled like an apply button. An issue full of them with no parsed jobs means
// the newsletter layout changed and the parser no longer reads it.
function applyLinkCount(html) {
  return (html.match(/>\s*(?:<[^>]+>\s*)*(?:view job|apply(?: here| now)?)\s*</gi) || []).length;
}

function landing(title, description, canonical, current, main, crumbs, robots, extraLd = []) {
  return pageHtml({
    robots,
    title,
    description,
    canonical,
    current,
    jsonLd: [breadcrumbLd(crumbs), ...extraLd],
    main,
    includeJoin: true,
  });
}

const BAND_AIRCRAFT_ORDER = [
  "PC-12",
  "Caravan",
  "Citation",
  "King Air",
  "Phenom",
  "Gulfstream",
  "Challenger",
  "HondaJet",
  "Learjet",
  "Hawker",
  "PC-24",
  "CRJ",
  "Global",
  "Falcon",
  "Embraer",
  "Boeing",
  "Cessna",
  "Beaver",
  "Casa",
  "Dash 8",
  "Sabre",
  "Vision Jet",
];

const TURBINE_AIRCRAFT = new Set([
  "PC-12",
  "Caravan",
  "Citation",
  "King Air",
  "Phenom",
  "Gulfstream",
  "Challenger",
  "HondaJet",
  "Learjet",
  "Hawker",
  "PC-24",
  "CRJ",
  "Global",
  "Falcon",
  "Embraer",
  "Boeing",
  "Vision Jet",
]);

function joinList(items) {
  if (!items.length) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function clipMeta(text) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (clean.length <= 160) return clean;
  return `${clean.slice(0, 157).replace(/\s+\S*$/, "")}…`;
}

function isoDay(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function formatUpdatedDate(day) {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function bandHoursRange(band) {
  return String(band.hours || "").replace(/ hours$/, "");
}

function bandH1(band) {
  return `${band.name} Pilot Jobs`;
}

function bandTitle(band) {
  return `${bandH1(band)} (${bandHoursRange(band)} Hours) | Tarmac Time`;
}

function jobBlob(job) {
  return `${job.title || ""} ${job.seat || ""}`;
}

function bandRoleNames(jobs) {
  const roles = [];
  if (jobs.some((job) => job.seat === "First Officer" || /first officer/i.test(job.title || ""))) roles.push("first officer");
  if (jobs.some((job) => /\bSIC\b|second[- ]in[- ]command/i.test(jobBlob(job)))) roles.push("SIC");
  if (jobs.some((job) => job.seat === "Captain" || /\b(?:captain|PIC|pilot in command)\b/i.test(job.title || ""))) roles.push("captain");
  if (jobs.some((job) => job.seat === "Instructor" || /instructor/i.test(job.title || ""))) roles.push("instructor");
  if (jobs.some((job) => job.seat === "Contract" || /\bcontract\b/i.test(job.title || ""))) roles.push("contract");
  return roles;
}

function bandAircraftNames(jobs, limit = 3) {
  const counts = new Map();
  for (const job of jobs) {
    for (const name of job.aircraftNames || []) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || BAND_AIRCRAFT_ORDER.indexOf(a[0]) - BAND_AIRCRAFT_ORDER.indexOf(b[0]) || a[0].localeCompare(b[0]))
    .map(([name]) => name)
    .slice(0, limit);
}

function turbineOnBoard(jobs) {
  return jobs.some((job) => (job.aircraftNames || []).some((name) => TURBINE_AIRCRAFT.has(name)));
}

export function bandMetaDescription(band, jobs) {
  const lead = `${band.name} pilot jobs for ${bandHoursRange(band)} hours`;
  const tail = " from named operators, with direct apply links.";
  if (!jobs.length) return `${lead}${tail}`;
  const roles = bandRoleNames(jobs);
  const aircraft = bandAircraftNames(jobs, 2);
  const turbine = turbineOnBoard(jobs) ? ["turbine"] : [];
  const packs = [
    [...roles, ...aircraft, ...turbine],
    [...roles, ...aircraft],
    [...roles.slice(0, 3), ...aircraft],
    [...roles.slice(0, 2), ...aircraft.slice(0, 1)],
    roles.slice(0, 3),
    aircraft,
  ];
  for (const bits of packs) {
    const text = bits.length ? `${lead}: ${joinList(bits)} roles${tail}` : `${lead}${tail}`;
    if (text.length <= 160) return text;
  }
  return clipMeta(`${lead}${tail}`);
}

function typicalJobsAnswer(band, jobs) {
  if (!jobs.length) {
    return `No ${band.name} postings are open on the board right now. Check this page after the next daily update.`;
  }
  const roles = bandRoleNames(jobs);
  const aircraft = bandAircraftNames(jobs, 4);
  let text = `Open ${band.name} listings on this page`;
  if (roles.length) text += ` include ${joinList(roles)} seats`;
  if (aircraft.length) text += `${roles.length ? ", and name" : " name"} aircraft such as ${joinList(aircraft)}`;
  text += ". Each employer sets its own hours, certificates, and medical. Read the listing before you apply.";
  return text;
}

export function bandFaqs(band, jobs) {
  const hours = bandHoursRange(band);
  const faqs = [];
  if (band.slug === "low-time") {
    faqs.push({
      q: "What counts as a low time pilot?",
      a: `On Tarmac Time, Low Time means ${hours} total hours. A job is listed in this band when the employer's published minimum falls in that range.`,
    });
    faqs.push({
      q: "Can you get a business aviation job with under 1,000 hours?",
      a: jobs.length
        ? `Yes. This page lists open seats whose published minimums are in the Low Time band${
            bandRoleNames(jobs).length ? `, including ${joinList(bandRoleNames(jobs))} roles` : ""
          }. Each listing names the operator and links to the employer page.`
        : "Some employers publish seats with minimums under 1,000 hours. This page lists those openings when they are on the Tarmac Time board. None are open here right now.",
    });
    faqs.push({
      q: "What jobs are typical for low time pilots?",
      a: typicalJobsAnswer(band, jobs),
    });
  } else if (band.slug === "middle-time") {
    faqs.push({
      q: "What counts as middle time on Tarmac Time?",
      a: `Middle Time means ${hours} total hours. A job is listed here when the employer's published minimum falls in that range.`,
    });
    faqs.push({
      q: "What jobs are typical for middle time pilots?",
      a: typicalJobsAnswer(band, jobs),
    });
    faqs.push({
      q: "Do middle time listings include captain seats?",
      a: jobs.some((job) => job.seat === "Captain" || /\b(?:captain|PIC|pilot in command)\b/i.test(job.title || ""))
        ? "Yes. Some open Middle Time listings are captain or PIC seats. Others are first officer or SIC roles. Read the hours and seat on each employer page."
        : "This band lists whatever open seats have published minimums of 1,001–2,000 hours. Captain seats appear here only when a current listing's minimum falls in that range.",
    });
  } else {
    faqs.push({
      q: "What counts as high time on Tarmac Time?",
      a: `High Time means ${hours} total hours. A job is listed here when the employer's published minimum is 2,001 hours or more.`,
    });
    faqs.push({
      q: "What jobs are typical for high time pilots?",
      a: typicalJobsAnswer(band, jobs),
    });
    faqs.push({
      q: "Do high time listings ask for ATP or type time?",
      a: jobs.some((job) => /\bATP\b|\btype[- ]?(?:rated|rating|time)\b/i.test([job.title, job.hoursText, job.notes, ...(job.requirements || [])].join(" ")))
        ? "Some current High Time listings name ATP or type time in the employer requirements. Confirm currency and medical class on the original listing."
        : "Read each High Time listing for the certificates, hours, and medical the employer asks for. Confirm currency on the original page.",
    });
  }
  faqs.push({
    q: "How often is this page updated?",
    a: "Tarmac Time rebuilds the public job board every day. A posting stays on this page while its employer apply link still checks as open. The Updated date is the last day this page's listings or copy changed.",
  });
  faqs.push({
    q: "How do I apply for a job on this page?",
    a: "Open the Sourced link on the card. It goes to the employer's own listing. Tarmac Time is not the employer and does not take applications.",
  });
  return faqs;
}

function faqHtml(band, faqs) {
  const heading =
    band.slug === "low-time"
      ? "Questions about low time pilot jobs"
      : `Questions about ${band.name.toLowerCase()} pilot jobs`;
  return `      <section class="band-faq" aria-labelledby="band-faq-title">
        <h2 id="band-faq-title">${escapeHtml(heading)}</h2>
        ${faqs
          .map(
            (item) => `<details>
          <summary>${escapeHtml(item.q)}</summary>
          <p>${escapeHtml(item.a)}</p>
        </details>`
          )
          .join("\n        ")}
      </section>`;
}

function faqLd(faqs) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };
}

function bandItemListLd(band, jobs) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: bandH1(band),
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `${SITE}${jobPagePath(job)}`,
      name: job.title,
    })),
  };
}

function bandPageLd(band, canonical, description, updated) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: bandH1(band),
    url: canonical,
    description,
    dateModified: updated,
  };
}

function bandRelatedLinks(band) {
  const guide =
    band.slug === "low-time"
      ? ` · <a href="/resources/low-time-business-aviation/">guide to low time business aviation jobs</a>`
      : "";
  return `<p><a href="/jobs/?band=${band.slug}">Filter the job board</a>${guide} · <a href="/salaries/">Disclosed pay</a></p>`;
}

function bandLandingHtml(band, matches, updated, crumbs) {
  const canonical = `${SITE}/time-bands/${band.slug}/`;
  const description = bandMetaDescription(band, matches);
  const faqs = bandFaqs(band, matches);
  const countLine = matches.length
    ? `${matches.length} posting${matches.length === 1 ? "" : "s"} on the board. Verify each role on the employer site.`
    : "No public postings in this band yet.";
  return landing(
    bandTitle(band),
    description,
    canonical,
    "bands",
    `      <section class="page-hero">
          <p class="kicker">${escapeHtml(band.hours)}</p>
          <h1>${escapeHtml(bandH1(band))}</h1>
          <p class="lede" style="margin-left:0">${escapeHtml(band.copy)}</p>
          <p class="muted band-updated">Updated <time datetime="${escapeHtml(updated)}">${escapeHtml(formatUpdatedDate(updated))}</time></p>
          <p class="muted">${countLine}</p>
          <div class="job-grid">${jobCards(matches) || "<p>No public postings in this band yet.</p>"}</div>
          ${bandRelatedLinks(band)}
        </section>
${faqHtml(band, faqs)}
${signupHtml()}`,
    crumbs,
    undefined,
    [bandPageLd(band, canonical, description, updated), bandItemListLd(band, matches), faqLd(faqs)]
  );
}

function stableUpdatedDate(url, render, now, store) {
  const today = isoDay(now);
  const prev = store[url];
  const candidate = prev && prev.lastmod ? prev.lastmod : today;
  if (prev && prev.hash && prev.lastmod && pageHash(render(candidate)) === prev.hash) return candidate;
  return today;
}

export async function generateSite(root, posts, bodies, now = Date.now(), { checkLinks = false } = {}) {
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

  const unreadable = parsedIssues
    .filter(({ parsed, clean }) => !parsed.jobs.length && applyLinkCount(clean) >= 3)
    .map(({ post }) => post.slug);

  // Sourced and feed jobs go first so a job keeps its page address if an issue lists it later.
  const sourced = await readSourcedJobs(root, now);
  const feedJobs = await readFeedJobs(root, { fetch: checkLinks, now });
  const feeds = await readFeedConfig(root);
  const feedCache = await readFeedCacheFile(root);
  const merged = uniqueJobs([...mergeFeedJobs(sourced, feedJobs), ...allJobs]).filter(
    (job) => !missingFromSuccessfulFeed(job, feeds, feedCache)
  );
  const everyJob = merged.map((job) => ({
    ...job,
    sourceType: job.feed ? "feed" : "one-off",
  }));
  // The same title and employer can appear in two issues under different links.
  const slugs = new Set();
  for (const job of everyJob) {
    const base = job.slug;
    for (let n = 2; slugs.has(job.slug); n += 1) job.slug = `${base}-${n}`;
    job.id = job.slug;
    slugs.add(job.slug);
  }
  let status = await readStatus(root);
  if (checkLinks) {
    status = await refreshStatus(everyJob, status, now);
    await writeStatus(root, status);
  }
  const openJobs = everyJob.filter((job) => isListed(job, status[statusKey(job)], now, { checkedThisRun: checkLinks }));
  if (everyJob.length && !openJobs.length) {
    throw new Error("Every posting would be taken down, so the site was left as it was.");
  }
  const listedJobs = applyJobOverrides(openJobs, await readJobOverrides(root));
  if (checkLinks) {
    status = await refreshFacts(listedJobs, status, now);
    await writeStatus(root, status);
  }
  const jobs = applyEmployerFacts(listedJobs, status);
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

  // jobs runs from the newest issue to the oldest, so the homepage shows the six newest open jobs.
  indexHtml = replaceMarked(
    indexHtml,
    "<!-- jobs:start -->",
    "<!-- jobs:end -->",
    jobs.slice(0, 6).map((job) => renderJobCard(job, { reveal: true })).join("\n          ")
  );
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
      const label = slug === "low-time" ? "Low Time" : slug === "middle-time" ? "Middle Time" : "High Time";
      const meta = bandCopy[slug];
      return `<a class="glass-card home-band-card reveal" href="/time-bands/${slug}/">
            <h3>${label}</h3>
            <p class="band-hours">${meta.hours}</p>
            <p>${meta.copy}</p>
          </a>`;
    })
    .join("\n          ");
  indexHtml = replaceMarked(indexHtml, "<!-- bands:start -->", "<!-- bands:end -->", bandCards);
  indexHtml = replaceMarked(indexHtml, "<!-- signup:start -->", "<!-- signup:end -->", signupHtml().trim());
  await writeFile(indexPath, indexHtml);

  await writeJobsBoard(root, jobs);

  const keepJobSlugs = new Set(jobs.map((job) => job.slug));
  for (const job of jobs) {
    await writePage(root, `jobs/${job.slug}/index.html`, renderJobPage(job, status[statusKey(job)]));
  }
  await removeStaleJobPages(root, keepJobSlugs);

  const crumbsHome = { name: "Home", url: `${SITE}/` };

  const bands = [
    { slug: "low-time", name: "Low Time", hours: "200–1,000 hours", copy: "Low Time listings are open seats whose published minimums fall between 200 and 1,000 hours, including instruction, SIC, and first officer roles." },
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
          ${bands.map((band) => `<a class="panel band-panel" href="/time-bands/${band.slug}/"><h2>${band.name}</h2><p>${band.hours}</p><p>${band.copy}</p><p class="band-panel-cta">${band.name} jobs</p></a>`).join("")}
        </div>
        <p><a href="/resources/low-time-business-aviation/">Low-time guide</a> · <a href="/salaries/">Disclosed pay</a> · <a href="/aircraft/">Jobs by aircraft</a></p>
      </section>
${signupHtml()}`,
      [crumbsHome, { name: "Time bands", url: `${SITE}/time-bands/` }]
    )
  );

  const lastmodStore = await readLastmodStore(root);
  for (const band of bands) {
    const matches = jobs.filter((job) => job.band === band.slug);
    const canonical = `${SITE}/time-bands/${band.slug}/`;
    const crumbs = [crumbsHome, { name: "Time bands", url: `${SITE}/time-bands/` }, { name: band.name, url: canonical }];
    const render = (updated) => bandLandingHtml(band, matches, updated, crumbs);
    // Keep the visible Updated date and dateModified on the same day as sitemap lastmod.
    // lastmod only moves when the page hash changes, so a no-op rebuild does not rewrite the date.
    const updated = stableUpdatedDate(canonical, render, now, lastmodStore);
    await writePage(root, `time-bands/${band.slug}/index.html`, render(updated));
  }

  const part135 = jobs.filter((job) => job.operation === "Part 135");
  if (part135.length || (await exists(root, "jobs/part-135/index.html"))) {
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
          <div class="job-grid">${jobCards(part135) || EMPTY_GRID}</div>
        </section>`,
        [crumbsHome, { name: "Jobs", url: `${SITE}/jobs/` }, { name: "Part 135", url: `${SITE}/jobs/part-135/` }],
        part135.length ? undefined : "noindex, follow"
      )
    );
  }

  const aircraftPages = [];
  for (const family of AIRCRAFT_FAMILIES) {
    const matches = jobs.filter((job) => (job.aircraftFamilies || []).includes(family.slug));
    // A page that exists stays up without its closed jobs, so old links and search results still work.
    if (!matches.length && !(await exists(root, `aircraft/${family.slug}/index.html`))) continue;
    if (matches.length) aircraftPages.push({ ...family, count: matches.length });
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
          <div class="job-grid">${jobCards(matches) || EMPTY_GRID}</div>
          <p><a href="/aircraft/">All aircraft pages</a> · <a href="/jobs/?aircraft=${family.slug}">Filter the board</a></p>
        </section>`,
        [crumbsHome, { name: "Aircraft", url: `${SITE}/aircraft/` }, { name: family.name, url: `${SITE}/aircraft/${family.slug}/` }],
        matches.length ? undefined : "noindex, follow"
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
        <p>See current <a href="/time-bands/low-time/">low time pilot jobs</a>.</p>
        <h2>Use the employer page, not a rumor</h2>
        <p>Every public card names the operator when the listing named it, and the Sourced button opens the original listing. If pay, rotation, or Part 91 versus Part 135 is missing, the card says so or leaves the field off. Do not treat any listing as proof the seat is still open.</p>
        <h2>Build the hours the listing actually asks for</h2>
        <p>Instruction, survey, and SIC roles are common first steps because the published minimums are lower. Keep the certificates the listing names — commercial, instrument, CFI, multi-engine — current, and apply on the employer site.</p>
${signupHtml()}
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
  for (const job of jobs) urls.push(`${SITE}${jobPagePath(job)}`);
  if (aircraftPages.length >= 2) urls.push(`${SITE}/aircraft/`);
  for (const family of aircraftPages) urls.push(`${SITE}/aircraft/${family.slug}/`);
  await writeSitemap(root, [...new Set(urls)], now);

  const unbanded = jobs.filter((job) => !job.band).map((job) => job.slug);
  return { open: open.length, jobs: jobs.length, unbanded, removed: everyJob.length - jobs.length, unreadable, aircraft: aircraftPages.length, paid: paid.length, operators: directory.operators.length };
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
