import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { groupOperators } from "./operators.mjs";

const root = new URL("../", import.meta.url);
const read = (rel) => readFile(new URL(rel, root), "utf8");
const home = await read("index.html");
const jobsPage = await read("jobs/index.html");
const jobsJs = await read("jobs.js");
const board = JSON.parse(await read("data/jobs.json"));
const personalHost = ["andrew", "brecht.com"].join("");

async function sitePages(dir = root) {
  const pages = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["node_modules", "worker", "scripts", "data", "assets"].includes(entry.name)) continue;
    if (entry.isDirectory()) pages.push(...(await sitePages(new URL(`${entry.name}/`, dir))));
    else if (entry.name.endsWith(".html")) pages.push(new URL(entry.name, dir));
  }
  return pages;
}

function navLinks(html, cls) {
  const nav = html.match(new RegExp(`<nav class="${cls}"[\\s\\S]*?</nav>`));
  if (!nav) return null;
  return [...nav[0].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
}

test("deleted reader, latest shortcut, and their gate script stay gone", async () => {
  for (const gone of ["issue", "latest", "gate.js", "archive", "contract-jobs", "operators", "criteria", "operators.js"]) {
    await assert.rejects(access(new URL(gone, root)), { code: "ENOENT" }, gone);
  }
  const sitemap = await read("sitemap.xml");
  assert.doesNotMatch(sitemap, /\/(issue|latest|archive|contract-jobs|operators|criteria)\//);
});

test("header nav and footer links are exactly Jobs, Time Bands, Subscribe on every page", async () => {
  const pages = await sitePages();
  assert.ok(pages.length >= 31, "pages " + pages.length);
  for (const page of pages) {
    const html = await readFile(page, "utf8");
    assert.deepEqual(navLinks(html, "site-nav"), ["Jobs", "Time Bands", "Subscribe"], page.pathname);
    assert.deepEqual(navLinks(html, "footer-links"), ["Jobs", "Time Bands", "Subscribe"], page.pathname);
    assert.doesNotMatch(html, /nav-mark|logo-mark\.svg/, page.pathname);
    assert.match(html, /<span class="nav-wordmark">Tarmac Time<\/span>/, page.pathname);
    const credits = [...html.matchAll(/<p class="credit">([\s\S]*?)<\/p>/g)].map((m) => m[1]);
    assert.deepEqual(credits, ["© 2026 Tarmac Time"], page.pathname);
    assert.doesNotMatch(html, /Created by Andrew Brecht|Tarmac Time,? LLC|®/, page.pathname);
    assert.equal(html.toLowerCase().includes(personalHost), false, page.pathname);
    assert.doesNotMatch(html, /href="[^"]*\/(operators|criteria|archive|contract-jobs|issue|latest)(\/|\?|")/, page.pathname);
    assert.doesNotMatch(html, /gate\.js/, page.pathname);
    assert.doesNotMatch(html, /source issue/i, page.pathname);
    assert.doesNotMatch(html, /\bfrom\b[^<]{0,60}\bissues?\b/i, page.pathname);
    assert.doesNotMatch(html, /<p class="job-fresh">From /, page.pathname);
  }
});

const fullJob = {
  slug: "captain-example",
  title: "Captain, Citation",
  employer: "Example Aviation",
  location: "Phoenix, AZ",
  icao: "KPHX",
  bandLabel: "Middle Time",
  operation: "Part 91",
  aircraftNames: ["Citation"],
  seat: "Captain",
  hoursText: "3,000 TT",
  requirements: ["ATP"],
  payText: "$150,000",
  payUnit: "year",
  applyUrl: "https://example.com/apply",
};
const bareJob = { slug: "pilot-example", title: "Pilot", employer: "Example Aviation", applyUrl: "https://example.com/apply" };

async function cardRenderers() {
  const { renderJobCard } = await import("./parse-issue.mjs");
  const source = ["escapeHtml", "payDisclosed", "haystack", "card"].map((name) => {
    const found = jobsJs.match(new RegExp(`  function ${name}\\([\\s\\S]*?\\n  }`));
    assert.ok(found, name);
    return found[0];
  });
  return { page: renderJobCard, board: new Function(`${source.join("\n")}\nreturn card;`)() };
}

const cardText = (html) => html.replace(/<[^>]+>/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean);

test("every job card shows only employer, title, location, band, disclosed pay, and Sourced", async () => {
  for (const [name, render] of Object.entries(await cardRenderers())) {
    assert.deepEqual(
      cardText(render(fullJob)),
      ["Example Aviation", "Captain, Citation", "Phoenix, AZ · KPHX", "Middle Time", "$150,000", "Sourced"],
      name
    );
    assert.deepEqual(cardText(render(bareJob)), ["Example Aviation", "Pilot", "Sourced"], name);
    assert.doesNotMatch(render({ ...fullJob, payUnit: "bonus" }), /150,000/, name);
    assert.match(render(fullJob), /href="https:\/\/example\.com\/apply" target="_blank" rel="noopener noreferrer">Sourced</, name);
  }
  assert.doesNotMatch(jobsJs, /Base not listed|Pay not listed|Verify on employer site|issue · Verify|Source issue/);
  assert.match(jobsPage, /Every listing names the operator and links directly to their application page\./);
  assert.doesNotMatch(jobsPage, /published Tarmac Time issues/);
});

test("the jobs.js version tag on the jobs page matches the file", () => {
  // Cloudflare and browsers keep jobs.js for hours, so a changed file needs a new address.
  const tag = createHash("sha1").update(`blob ${Buffer.byteLength(jobsJs)}\0${jobsJs}`).digest("hex").slice(0, 8);
  assert.ok(jobsPage.includes(`src="/jobs.js?v=${tag}"`), `jobs.js changed: set its tag in jobs/index.html to ?v=${tag}`);
});

test("hero subline and metadata are jobs-first", () => {
  const heroCopy = home.match(/<div class="takeoff-copy">([\s\S]*?)<\/div>/)[1];
  assert.match(heroCopy, /<h1><span class="hero-word hero-wordmark">Tarmac Time<\/span><\/h1>/);
  assert.doesNotMatch(heroCopy, /<p\b|hero-lede/);
  assert.equal(heroCopy.replace(/<[^>]+>/g, "").trim(), "Tarmac Time");
  assert.doesNotMatch(home, /Named employers|Direct pilot jobs from real operators/);
  assert.doesNotMatch(home, /Skip intro|Scroll to take off|skip-intro|takeoff-cue/);
  assert.doesNotMatch(home, /curated letter|Public issues|public issues/i);
  assert.match(home, /<title>Tarmac Time — Pilot Jobs Sourced Straight from the Operator<\/title>/);
});

test("#home-start has the jobs-first hero and What is Tarmac Time section, with no stats boxes", () => {
  const body = home.slice(home.indexOf('id="home-start"'), home.indexOf("</main>"));
  const jobs = board.jobs;
  const open = jobs.length;
  const employers = new Set(jobs.map((job) => job.employer)).size;
  const low = jobs.filter((job) => job.band === "low-time").length;
  const paid = jobs.filter((job) => job.payText && job.payUnit !== "bonus").length;
  assert.equal(groupOperators(jobs).operators.length, employers);
  const ctas = body.match(/<div class="home-jobs-ctas">([\s\S]*?)<\/div>/)[1];
  assert.equal((ctas.match(/<a\b/g) || []).length, 1);
  assert.match(ctas, /^\s*<a class="btn btn-gold home-jobs-cta-primary" href="\/jobs\/">Open positions<\/a>\s*$/);
  assert.doesNotMatch(body, /Browse \d+ open roles|Low-time roles \(\d+\)|home-jobs-cta-secondary/);
  assert.doesNotMatch(body, /home-jobs-search|id="home-jobs-search"|Search jobs|All flight times|class="search-bar/);
  assert.doesNotMatch(body, /kpi-strip|home-jobs-kpis|class="kpi"|data-count|stats:start|stats:end/);
  assert.doesNotMatch(home, /kpi-strip|home-jobs-kpis/);
  assert.doesNotMatch(body, /<span>(Open roles|Employers|Low-time roles|With disclosed pay)<\/span>/);
  assert.match(body, /<h2 id="about-heading">What is Tarmac Time\?<\/h2>/);
  const about = body.slice(body.indexOf('id="about"'), body.indexOf('id="featured-jobs"'));
  const ledes = [...about.matchAll(/<p class="lede home-about-lede">([\s\S]*?)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(ledes, ["Every posting and employer link is open. No locks. No paywalls. No forced sign-ups."]);
  assert.match(about, /<p class="home-about-statement">Pick your flight time\. Go straight to the employer\.<\/p>/);
  const blurbs = [...about.matchAll(/<article class="glass-card home-pillar-card reveal">[\s\S]*?<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(blurbs, ["Low, middle, or high time. Then apply.", "Unlike other job boards, jobs stay fully open.", "Named operators. Direct apply links."]);
  assert.doesNotMatch(about, /Three steps from search to application|home-about-how|home-how-steps|home-step-card|id="how"/);
  assert.doesNotMatch(home, /Three steps from search to application/);
  for (const line of blurbs) assert.ok(line.split(/\s+/).length <= 10, line);
  assert.match(body, /Pick your flight time/);
  assert.match(body, /Nothing is locked/);
  assert.match(body, /Straight to the employer/);
  assert.match(body, /Browse by flight time/);
  assert.doesNotMatch(body, /Browse by flight time &amp; aircraft|aircraft families|home-quick-browse/);
  assert.match(body, /View all pilot jobs/);
  assert.doesNotMatch(body, /View all \d+ pilot jobs/);
  assert.match(body, /Browse all roles/);
  assert.doesNotMatch(body, /Browse all \d+ roles/);
  assert.doesNotMatch(body, /maintenance|flight attendant|<dialog/i);
  const order = ["home-jobs-hero", 'id="bands"', 'id="about"', 'id="featured-jobs"', 'id="join"'].map((key) => body.indexOf(key));
  for (let i = 1; i < order.length; i += 1) assert.ok(order[i - 1] >= 0 && order[i - 1] < order[i], "order " + i);
  assert.equal((body.match(/class="job-card home-job-card/g) || []).length, 6);
  assert.equal((body.match(/>Sourced<\/a>/g) || []).length, 6);
  assert.match(body, /<label for="first-name">First name<\/label>/);
  assert.doesNotMatch(body, /Optional<\/span>/);
  assert.doesNotMatch(body, /name="first_name"[^>]*required/);
});

test("jobs board accepts band=Low Time links", () => {
  assert.match(jobsJs, /state\.band = normalizeBand\(p\.get\("band"\) \|\| ""\)/);
  assert.match(jobsJs, /key === "low" \|\| key === "low-time"/);
});

test("top bar hides on the opening jet screen and returns at #home-start", async () => {
  const homeJs = await read("home.js");
  const css = await read("styles.css");
  // Set before first paint only when scripts run and the URL has no in-page target.
  assert.match(home, /document\.documentElement\.classList\.add\("js"\);[\s\S]*?classList\.add\("intro-at-top"\)/);
  assert.doesNotMatch(home, /tarmac-intro-seen|intro-skipped/);
  assert.match(home, /if \(!location\.hash \|\| location\.hash === "#main"/);
  assert.match(homeJs, /root\.classList\.add\("intro-at-top"\)/);
  assert.match(homeJs, /header\.setAttribute\("inert", ""\)/);
  assert.match(homeJs, /header\.setAttribute\("aria-hidden", "true"\)/);
  assert.match(homeJs, /updateIntroHeader\(\);/);
  assert.match(homeJs, /HOLD_MS = 2500/);
  // Hidden state only applies with JS, only on the homepage, and disables pointer events.
  assert.match(css, /html\.js\.intro-at-top body\.home-page \.site-header \{[\s\S]*?opacity: 0;[\s\S]*?visibility: hidden;[\s\S]*?pointer-events: none;/);
  assert.doesNotMatch(css, /(^|\n)\.intro-at-top[^{]*\.site-header/);
  assert.doesNotMatch(css, /body:not\(\.home-page\)[^{]*\.site-header[^}]*opacity: 0/);
  assert.match(home, /<h1><span class="hero-word hero-wordmark">Tarmac Time<\/span><\/h1>/);
  assert.doesNotMatch(home, /Skip intro|Scroll to take off/);
});

test("no locked, blurred, or gated job cards remain anywhere", async () => {
  const lockPattern = /(?<!un)(?<!Opa-)(?<!no )lock(?!up)(?!ed cards)|unlock modal|unlock to|is-locked|is-locked|employer-blur|job-lock|jobs-lock|data-unlock|<dialog|gate\.js|Subscribe free to reveal|Reveal employer/i;
  for (const page of await sitePages()) {
    const html = (await readFile(page, "utf8"))
      .replaceAll("No locks.", "")
      .replaceAll("Nothing is locked", "");
    assert.doesNotMatch(html, lockPattern, page.pathname);
  }
  for (const file of ["jobs.js", "home.js", "join.js", "nav.js"]) {
    assert.doesNotMatch(await read(file), /unlock|is-locked|employer-blur|gate\.js|<dialog/i, file);
  }
  await assert.rejects(access(new URL("gate.js", root)), { code: "ENOENT" });
  assert.equal(board.jobs.length, board.postingCount);
  for (const job of board.jobs) {
    assert.ok(job.employer && job.employer !== "Not listed", job.slug);
    assert.match(job.applyUrl || "", /^https?:\/\//, job.slug);
  }
});
