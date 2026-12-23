import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { AIRCRAFT_FAMILIES } from "./parse-issue.mjs";
import { groupOperators, postingAircraft, postingBase, postingOperations } from "./operators.mjs";

const personalHost = ["andrew", "brecht.com"].join("");

const home = await readFile(new URL("../index.html", import.meta.url), "utf8");
const archive = await readFile(new URL("../archive/index.html", import.meta.url), "utf8");
const issue = await readFile(new URL("../issue/index.html", import.meta.url), "utf8");
const latest = await readFile(new URL("../latest/index.html", import.meta.url), "utf8");
const missing = await readFile(new URL("../404.html", import.meta.url), "utf8");
const robots = await readFile(new URL("../robots.txt", import.meta.url), "utf8");
const sitemap = await readFile(new URL("../sitemap.xml", import.meta.url), "utf8");
const join = await readFile(new URL("../join.js", import.meta.url), "utf8");
const favicon = await readFile(new URL("../favicon.ico", import.meta.url));

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) =>
    JSON.parse(match[1])
  );
}

test("homepage is crawlable and the signup form is intact", () => {
  assert.match(home, /<title>Tarmac Time — Business Aviation Pilot Jobs &amp; Careers<\/title>/);
  assert.match(home, /Named employers/);
  assert.match(home, /alt="Tarmac Time, business aviation careers"/);
  assert.match(home, /action="\/jobs\/"/);
  assert.match(home, /id="join-form"/);
  assert.match(home, /name="email"/);
  assert.match(home, /src="\/join\.js"/);
  assert.doesNotMatch(home, /Loading issues/);
  assert.doesNotMatch(home, /Latest public issues/);
  assert.doesNotMatch(home, /id="issue-list"/);
  assert.doesNotMatch(home, /issues:start/);
  assert.match(home, /id="first-name"/);
  assert.match(home, /<label for="first-name">First name<\/label>/);
  assert.doesNotMatch(home, /First name <span>Optional<\/span>/);
  assert.match(home, /id="company"/);
  assert.match(home, /id="join-status"/);
  assert.ok(home.indexOf("home-start-panel") < home.indexOf('id="join"'));
  assert.match(home, /href="\/archive\/"/);
  assert.match(archive, /class="issue-title"/);
  assert.match(archive, /class="issue-date"/);
  assert.doesNotMatch(home, /beehiiv\.com\/p\//);

  const blocks = jsonLdBlocks(home);
  const graph = blocks.find((block) => Array.isArray(block["@graph"]))["@graph"];
  assert.deepEqual(
    graph.map((node) => node["@type"]).sort(),
    ["Organization", "Periodical", "WebSite"]
  );
  const org = graph.find((node) => node["@type"] === "Organization");
  assert.equal(org.founder["@type"], "Person");
  assert.equal(org.founder.name, "Andrew Brecht");
  assert.equal(org.founder.url, undefined);
  assert.deepEqual(org.sameAs, ["https://tarmactime.beehiiv.com/", "https://www.instagram.com/tarmac.time/"]);

  const list = blocks.find((block) => block["@type"] === "ItemList");
  assert.ok(list.numberOfItems >= 1);
  assert.equal(list.itemListElement[0].item["@type"], "PublicationIssue");
  for (const entry of list.itemListElement) {
    const item = entry.item;
    assert.equal(typeof item.name, "string");
    assert.equal(typeof item.isAccessibleForFree, "boolean");
    if (item.isAccessibleForFree) {
      assert.match(item.url, /^https:\/\/tarmactime\.com\/issue\/[a-z0-9-]+\/$/);
    } else {
      assert.equal(item.url, undefined);
    }
  }
  assert.match(home, /© 2026 Tarmac Time/);
  assert.doesNotMatch(home, /Created by Andrew Brecht/);
  assert.equal(home.toLowerCase().includes(personalHost), false);
});

test("archive lists the same public issues and issue pages stay gated", () => {
  assert.match(archive, /<link rel="canonical" href="https:\/\/tarmactime\.com\/archive\/"/);
  assert.match(archive, /<h1>Past issues<\/h1>/);
  assert.match(archive, /class="issue-title"/);
  assert.match(archive, /src="\/gate\.js"/);
  assert.doesNotMatch(archive, /noindex/);
  assert.doesNotMatch(archive, /Loading issues/);
  assert.equal(jsonLdBlocks(archive).some((block) => block["@type"] === "CollectionPage"), true);
  assert.match(issue, /<meta name="robots" content="noindex"/);
  assert.match(latest, /<meta name="robots" content="noindex"/);
  assert.match(missing, /<meta name="robots" content="noindex"/);
  assert.match(missing, /<h1>That page is not <em>on the list\.<\/em><\/h1>/);
  assert.match(missing, /href="\/"/);
});

test("robots and sitemap name the public pages", () => {
  assert.match(robots, /content signals/);
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \//);
  assert.doesNotMatch(robots, /Disallow:/);
  assert.match(robots, /Sitemap: https:\/\/tarmactime\.com\/sitemap\.xml/);
  assert.match(sitemap, /<loc>https:\/\/tarmactime\.com\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/tarmactime\.com\/archive\/<\/loc>/);
  assert.doesNotMatch(sitemap, /<loc>https:\/\/tarmactime\.com\/issue\/<\/loc>/);
  assert.doesNotMatch(sitemap, /\/issue\/\?/);
  assert.doesNotMatch(sitemap, /\/latest\//);
  assert.equal(favicon.subarray(0, 4).toString("hex"), "00000100");
  assert.match(join, /https:\/\/tarmactime-signup\.tarmactime\.workers\.dev\//);
  for (const html of [home, archive, issue, latest, missing]) {
    assert.match(html, /© 2026 Tarmac Time/);
    assert.doesNotMatch(html, /Created by Andrew Brecht/);
    assert.equal(html.toLowerCase().includes(personalHost), false);
  }
});

test("open issue pages are crawlable and listed in the sitemap", async () => {
  const entries = await readdir(new URL("../issue", import.meta.url), { withFileTypes: true });
  const pages = entries.filter((entry) => entry.isDirectory());
  for (const entry of pages) {
    const page = await readFile(new URL(`../issue/${entry.name}/index.html`, import.meta.url), "utf8");
    assert.equal(page.includes("noindex"), false, entry.name);
    assert.match(page, new RegExp(`rel="canonical" href="https://tarmactime.com/issue/${entry.name}/"`));
    assert.match(page, /"@type": "NewsArticle"/);
    assert.match(page, /"name": "Andrew Brecht"/);
    assert.match(page, /"name": "Tarmac Time"/);
    assert.match(page, /id="join-form"/);
    assert.match(page, /© 2026 Tarmac Time/);
    assert.doesNotMatch(page, /Created by Andrew Brecht/);
    assert.equal(page.toLowerCase().includes(personalHost), false);
    assert.match(sitemap, new RegExp(`<loc>https://tarmactime.com/issue/${entry.name}/</loc>`));
    assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  }
});

const operatorsPage = await readFile(new URL("../operators/index.html", import.meta.url), "utf8");
const board = JSON.parse(await readFile(new URL("../data/jobs.json", import.meta.url), "utf8"));

async function sitePages(dir = new URL("../", import.meta.url)) {
  const pages = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["node_modules", "worker", "scripts", "data", "assets"].includes(entry.name)) continue;
    if (entry.isDirectory()) pages.push(...(await sitePages(new URL(`${entry.name}/`, dir))));
    else if (entry.name.endsWith(".html")) pages.push(new URL(entry.name, dir));
  }
  return pages;
}

function decode(text) {
  return text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

test("operator grouping merges only case, spacing, and punctuation variants", () => {
  const job = (employer, extra = {}) => ({ employer, title: "Pilot", issueSlug: "a", issueTitle: "A", issueDate: "2026-06-01T00:00:00.000Z", ...extra });
  const { operators, unnamed } = groupOperators([
    job("Acme Jets, Inc."),
    job("ACME  Jets Inc", { issueSlug: "b", issueTitle: "B", issueDate: "2026-07-01T00:00:00.000Z" }),
    job("Priester Aviation"),
    job("George J. Priester Aviation"),
    job("Revolution Geosystems"),
    job("Revolution Flight LLC"),
    job("Not listed"),
    job(""),
  ]);
  assert.equal(unnamed, 2);
  assert.deepEqual(operators.map((operator) => [operator.name, operator.count]), [
    ["Acme Jets, Inc.", 2],
    ["Priester Aviation", 2],
    ["Revolution Geosystems", 2],
  ]);
  assert.equal(operators[0].lastSeen, "2026-07-01T00:00:00.000Z");
  assert.deepEqual(operators[0].issues.map((issue) => issue.slug), ["b", "a"]);
});

test("operator facts ignore pilot requirements and look-alike words", () => {
  assert.deepEqual(postingOperations({ title: "Chief Pilot", requirements: ["PIC (Part 121 or 135): 3 yrs minimum"] }), []);
  assert.deepEqual(postingOperations({ title: "Captain", notes: "Part 135 experience required" }), []);
  assert.deepEqual(postingOperations({ title: "FO", location: "Part 135 Charter" }), ["Part 135"]);
  assert.equal(postingBase({ location: "Part 135 Charter" }), "");
  assert.equal(postingBase({ location: "Operation Bases Listed In Application" }), "");
  assert.equal(postingBase({ location: "Tampa, FL (KTPA)", icao: "KTPA" }), "Tampa, FL (KTPA)");
  assert.deepEqual(postingAircraft({ title: "Cherokee 6 Pilot", aircraftFamilies: [] }).map((item) => item.name), ["Cherokee"]);
  assert.deepEqual(postingAircraft({ title: "CFI", location: "Falcon Field (Mesa/Phoenix, AZ)", aircraftFamilies: [] }), []);
});

test("operator directory accounts for every public posting", () => {
  const { operators, unnamed } = groupOperators(board.jobs);
  assert.equal(operators.reduce((sum, operator) => sum + operator.count, 0) + unnamed, board.postingCount);
  const cards = [...operatorsPage.matchAll(/<article class="glass-card op-card"[^>]*data-name="([^"]*)" data-count="(\d+)"/g)];
  assert.deepEqual(cards.map((card) => [decode(card[1]), Number(card[2])]), operators.map((operator) => [operator.name, operator.count]));
  assert.match(operatorsPage, new RegExp(`<strong>${operators.length}</strong><span>Operators</span>`));
  assert.match(operatorsPage, new RegExp(`<strong>${board.postingCount}</strong><span>Public postings</span>`));
  assert.match(operatorsPage, new RegExp(`<strong>${board.publicIssueCount}</strong><span>Public issues</span>`));
});

test("every operator card shows only facts found in its own postings", () => {
  const cards = operatorsPage.match(/<article class="glass-card op-card"[\s\S]*?<\/article>/g);
  for (const card of cards) {
    const name = decode(card.match(/data-name="([^"]*)"/)[1]);
    const jobs = board.jobs.filter((job) => job.employer === name);
    assert.ok(jobs.length, name);
    const source = JSON.stringify(jobs);
    for (const [, tag] of card.matchAll(/class="badge op-tag">([^<]+)</g)) assert.ok(source.includes(tag), `${name}: ${tag}`);
    for (const [, slug] of card.matchAll(/href="\/aircraft\/([^/]+)\/"/g)) {
      assert.ok(AIRCRAFT_FAMILIES.some((family) => family.slug === slug), slug);
      assert.ok(jobs.some((job) => postingAircraft(job).some((item) => item.slug === slug)), `${name}: ${slug}`);
    }
    const base = decode(card.match(/class="op-base">([^<]*)</)[1]);
    if (base !== "Base not listed") {
      for (const job of jobs.filter((item) => postingBase(item))) assert.ok(base.includes(postingBase(job)), name);
    } else assert.ok(jobs.every((job) => !postingBase(job)), name);
    assert.equal((card.match(/class="op-pay"/g) || []).length, jobs.filter((job) => job.payText).length, name);
    for (const job of jobs) if (job.payText) assert.ok(decode(card).includes(job.payText), name);

    const issues = new Map(jobs.flatMap((job) => [[job.issueSlug, job.issueDate], ...(job.alsoListedIn || []).map((item) => [item.slug, item.date])]));
    assert.deepEqual([...card.matchAll(/href="\/issue\/([^/]+)\/"/g)].map((match) => match[1]).sort(), [...issues.keys()].sort(), name);
    const newest = [...issues.values()].sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    assert.equal(card.match(/<time datetime="([^"]+)"/)[1], newest, name);
    assert.ok(card.includes(`href="/jobs/?q=${encodeURIComponent(name)}"`), name);
    assert.doesNotMatch(card, /verified|headquarter|fleet|mailto:|tel:/i, name);
  }
});

test("operator directory has SEO metadata, JSON-LD, and a sitemap entry", () => {
  const url = "https://tarmactime.com/operators/";
  assert.ok(operatorsPage.includes(`<link rel="canonical" href="${url}"`));
  assert.match(operatorsPage, /<meta name="robots" content="index, follow"/);
  assert.ok(operatorsPage.includes(`property="og:url" content="${url}"`));
  for (const tag of ['property="og:title"', 'property="og:description"', 'property="og:image"', 'name="twitter:card"', 'name="twitter:title"']) {
    assert.ok(operatorsPage.includes(tag), tag);
  }
  const blocks = jsonLdBlocks(operatorsPage);
  const collection = blocks.find((block) => block["@type"] === "CollectionPage");
  assert.equal(collection.url, url);
  assert.equal(collection.mainEntity.numberOfItems, groupOperators(board.jobs).operators.length);
  for (const item of collection.mainEntity.itemListElement) assert.ok(operatorsPage.includes(`id="${item.url.split("#")[1]}"`), item.name);
  assert.equal(blocks.find((block) => block["@type"] === "BreadcrumbList").itemListElement.at(-1).item, url);
  assert.ok(sitemap.includes(`<loc>${url}</loc>`));
  assert.match(operatorsPage, /id="operator-filters"[^>]* hidden>/);
  assert.match(operatorsPage, /src="\/operators\.js"/);
});

test("every page keeps the exact footer credit and links the directory", async () => {
  for (const page of await sitePages()) {
    const html = await readFile(page, "utf8");
    assert.match(html, /<p class="credit">© 2026 Tarmac Time<\/p>/, page.pathname);
    assert.doesNotMatch(html, /Created by Andrew Brecht|Tarmac Time,? LLC|®/, page.pathname);
    assert.equal(html.toLowerCase().includes(personalHost), false, page.pathname);
    for (const nav of html.match(/<nav class="(?:site-nav|footer-links)"[\s\S]*?<\/nav>/g) || []) {
      assert.match(nav, /href="\/operators\/"/, page.pathname);
    }
  }
});

test("archive tags follow the letter, and the two duplicate employers collapse", async () => {
  const { parseIssueHtml, uniqueJobs, canonicalEmployer } = await import("./parse-issue.mjs");
  const { readFile } = await import("node:fs/promises");
  const parse = async (slug) =>
    parseIssueHtml(await readFile(new URL(`../data/issue-sources/${slug}.html`, import.meta.url), "utf8"), {
      slug,
      title: slug,
      publish_date: "2026-06-01T00:00:00.000Z",
    }).jobs;

  const island = (await parse("low-time-pilot-jobs-as-low-as-250-total-time-open-now")).find((job) => job.employer === "Island Air Service");
  assert.equal(island.title, "Cherokee 6 Pilot");
  assert.deepEqual(island.aircraftFamilies, []);

  for (const slug of ["low-time-pilot-jobs", "tarmac-time-vol-001"]) {
    const thrust = (await parse(slug)).find((job) => job.employer === "Thrust Flight Group");
    assert.match(thrust.location, /Falcon Field/);
    assert.deepEqual(thrust.aircraftFamilies, [], slug);
  }
  const globus = (await parse("from-vision-jets-to-king-airs-this-week-s-pilot-jobs")).find((job) => job.employer === "Globus Medical");
  assert.ok(globus.aircraftFamilies.includes("falcon"));

  const makers = (await parse("take-flight-10-pilot-jobs-from-sic-to-chief-pilot-positions")).find((job) => job.employer === "Makers Air");
  assert.match(makers.requirements.join(" "), /PIC \(Part 121 or 135\)/);
  assert.equal(makers.operation, "");

  const contour = (await parse("tarmac-time-003")).find((job) => job.employer === "Contour Aviation");
  assert.equal(contour.title, "First Officer CRJ200");
  assert.deepEqual(contour.aircraftNames, ["CRJ"]);

  const airnet = (await parse("10pilotjobsopen")).find((job) => job.employer === "AirNet II");
  assert.equal(airnet.title, "Baron 58 PIC / Lear 35 SIC");
  assert.deepEqual(airnet.aircraftNames, ["Learjet"]);
  assert.equal(airnet.seat, "");

  const north = (await parse("tarmac-time-vol-005")).find((job) => job.title === "Turbine/Jet Pilot (SIC/PIC)");
  assert.equal(north.seat, "");

  const kept = [
    ["tarmac-time-vol-001", "Tradewind Aviation", "Part 135"],
    ["tarmac-time-vol-001", "Alaska Seaplanes", "Part 135"],
    ["tarmac-time-vol-002", "FlyUSA", "Part 135"],
    ["tarmac-time-vol-002", "Jett Aircraft", "Part 135"],
    ["tarmac-time-vol-002", "Sierra Charlie Aviation", "Part 61"],
  ];
  for (const [slug, employer, operation] of kept) {
    const job = (await parse(slug)).find((item) => item.employer === employer);
    assert.equal(job.operation, operation, employer);
  }

  assert.equal(canonicalEmployer("Revolution Flight LLC"), "Revolution Geosystems");
  assert.equal(canonicalEmployer("George J. Priester Aviation"), "Priester Aviation");

  const revolution = uniqueJobs([
    ...(await parse("tarmac-time-vol-005")).filter((job) => /Revolution/.test(job.employer)),
    ...(await parse("from-vision-jets-to-king-airs-this-week-s-pilot-jobs")).filter((job) => /Revolution/.test(job.employer)),
  ]);
  assert.equal(revolution.length, 1);
  assert.equal(revolution[0].employer, "Revolution Geosystems");
  assert.deepEqual(revolution[0].employerListedAs, ["Revolution Flight LLC"]);
  assert.equal(revolution[0].alsoListedIn.length, 1);

  const cessna = await readFile(new URL("../aircraft/cessna/index.html", import.meta.url), "utf8");
  const falcon = await readFile(new URL("../aircraft/falcon/index.html", import.meta.url), "utf8");
  const learjet = await readFile(new URL("../aircraft/learjet/index.html", import.meta.url), "utf8");
  const crj = await readFile(new URL("../aircraft/crj/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(cessna, /Island Air Service/);
  assert.match(cessna, /A2G International/);
  assert.doesNotMatch(falcon, /Thrust Flight/);
  assert.match(falcon, /Globus Medical/);
  assert.match(learjet, /AirNet II/);
  assert.match(crj, /Contour Aviation/);
  assert.doesNotMatch(operatorsPage, /Part 121/);
  assert.match(operatorsPage, /Also listed as Revolution Flight LLC/);
  assert.match(operatorsPage, /Also listed as George J\. Priester Aviation/);
  assert.equal(board.postingCount, 93);
  assert.equal(board.jobs.filter((job) => /Revolution/.test(job.employer)).length, 1);
  assert.equal(board.jobs.filter((job) => job.employer === "Priester Aviation").length, 2);
  assert.equal(board.jobs.some((job) => job.employer === "George J. Priester Aviation"), false);
  const salaries = await readFile(new URL("../salaries/index.html", import.meta.url), "utf8");
  assert.match(salaries, /\$195,000- \$210,000\/year/);
  assert.match(salaries, /Priester Aviation/);
});

test("aircraft pages use singular mentions for a single posting", async () => {
  const pages = (await readdir(new URL("../aircraft/", import.meta.url), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.ok(pages.length > 1);
  let singular = 0;
  for (const slug of pages) {
    const html = await readFile(new URL(`../aircraft/${slug}/index.html`, import.meta.url), "utf8");
    const line = html.match(/<p class="lede"[^>]*>(\d+) public posting(s?) (mention|mentions) /);
    assert.ok(line, slug);
    const count = Number(line[1]);
    if (count === 1) {
      singular += 1;
      assert.equal(line[2], "", slug);
      assert.equal(line[3], "mentions", slug);
    } else {
      assert.equal(line[2], "s", slug);
      assert.equal(line[3], "mention", slug);
    }
    assert.doesNotMatch(html, /\b1 public posting mention /, slug);
    assert.doesNotMatch(html, /\b1 public postings\b/, slug);
  }
  assert.ok(singular >= 1);
  const falcon = await readFile(new URL("../aircraft/falcon/index.html", import.meta.url), "utf8");
  const crj = await readFile(new URL("../aircraft/crj/index.html", import.meta.url), "utf8");
  assert.match(falcon, /1 public posting mentions Falcon\./);
  assert.match(crj, /1 public posting mentions CRJ\./);
});

test("the jobs unlock modal keeps its top edge in view", async () => {
  const jobsJs = await readFile(new URL("../jobs.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(jobsJs, /email\.focus\(\{ preventScroll: true \}\)/);
  assert.match(jobsJs, /modal\.scrollTop = 0/);
  assert.match(css, /\.jobs-unlock \{[^}]*overflow: auto/s);
  assert.match(css, /margin-top: 0\.75rem/);
});

test("the daily refresh commits the operator directory", async () => {
  const workflow = await readFile(new URL("../.github/workflows/refresh-issues.yml", import.meta.url), "utf8");
  assert.match(workflow, /git add -A -- [^\n]*\boperators\b/);
  assert.match(workflow, /git add -A -- [^\n]*\bcontract-jobs\b/);
});

test("contract jobs is a noindex coming-soon page linked from every nav", async () => {
  const page = await readFile(new URL("../contract-jobs/index.html", import.meta.url), "utf8");
  assert.match(page, /<meta name="robots" content="noindex, follow"/);
  assert.match(page, /<p class="kicker">Coming soon<\/p>/);
  assert.match(page, /<h1>Contract Jobs<\/h1>/);
  assert.match(page, /A dedicated feed for contract pilot flying is coming soon/);
  assert.match(page, /Join the list to hear when Contract Jobs opens/);
  assert.match(page, /id="join-form"/);
  assert.match(page, /src="\/join\.js"/);
  assert.match(page, /href="\/jobs\/"/);
  assert.match(page, /href="\/operators\/"/);
  assert.match(page, /aria-current="page"/);
  assert.doesNotMatch(page, /class="job-card"/);
  assert.doesNotMatch(page, /\$\d/);
  assert.doesNotMatch(sitemap, /\/contract-jobs\//);
  assert.match(join, /https:\/\/tarmactime-signup\.tarmactime\.workers\.dev\//);
  for (const sitePage of await sitePages()) {
    const html = await readFile(sitePage, "utf8");
    for (const nav of html.match(/<nav class="(?:site-nav|footer-links)"[\s\S]*?<\/nav>/g) || []) {
      assert.match(nav, /href="\/contract-jobs\/"/, sitePage.pathname);
      assert.match(nav, /<span>Soon<\/span>/, sitePage.pathname);
    }
  }
});

test("first name stays optional and the label no longer says Optional", async () => {
  for (const page of await sitePages()) {
    const html = await readFile(page, "utf8");
    assert.doesNotMatch(html, /First name <span>Optional<\/span>/, page.pathname);
    if (html.includes('name="first_name"')) {
      assert.match(html, /<label for="(?:first-name|jobs-unlock-name)">First name<\/label>/, page.pathname);
      assert.doesNotMatch(html, /name="first_name"[^>]*required/, page.pathname);
    }
  }
  const gate = await readFile(new URL("../gate.js", import.meta.url), "utf8");
  assert.match(gate, /First name<\/label>/);
  assert.doesNotMatch(gate, /First name <span>Optional<\/span>/);
  assert.match(gate, /id="gate-name"/);
});
