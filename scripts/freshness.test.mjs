import test from "node:test";
import assert from "node:assert/strict";
import { parseIssueHtml, uniqueJobs } from "./parse-issue.mjs";
import { readFile } from "node:fs/promises";
import { checkUrl, checkJob, classify, isListed, nextEntry, postingId, refreshStatus, statusKey } from "./job-status.mjs";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-28T12:00:00.000Z");
const line = (heading, details, href = "https://example.com/jobs/12345") =>
  `<p><b>${heading}</b> · ${details} · <a href="${href}">Apply</a></p>`;

test("one-line postings are read, with band, base, hours, and pay", () => {
  const { jobs } = parseIssueHtml(
    `<h2>Low Time | 200–1,000 hours</h2>` +
      line("First Officer, PC-12 — Example Air", "Boston (BOS) or Portland (PDX). 700–1,100 TT, 1st class medical. $33.50 per flight hour ($30,000 a year).") +
      `<h2>Mid-career</h2>` +
      line("SIC, Challenger 300 — Sample Jets", "St. Louis, MO (KSTL), 1,500 TT, $124k–$160k") +
      `<h2>Beyond the Cockpit</h2>` +
      line("Flight Attendant — Example Air", "Boston, MA. $52,000 a year.") +
      `<h2>Business Aviation Update</h2><p><b>News.</b> Text. Source: <a href="https://example.com/n">AIN</a>.</p>`,
    { id: "a" }
  );
  assert.equal(jobs.length, 2);
  const [first, second] = jobs;
  assert.deepEqual(
    [first.title, first.employer, first.location, first.band, first.seat, first.minHours, first.payText],
    ["First Officer, PC-12", "Example Air", "Boston (BOS) or Portland (PDX)", "low-time", "First Officer", 700, "$33.50/hour"]
  );
  assert.deepEqual(
    [second.location, second.state, second.icao, second.band, second.minHours, second.payMin, second.payMax, second.payUnit],
    ["St. Louis, MO (KSTL)", "MO", "KSTL", "middle-time", 1500, 124000, 160000, "year"]
  );
});

test("a total-time range is banded by its minimum hours", () => {
  const inline = parseIssueHtml(
    `<h2>High Time | 2,001+ hours</h2>` +
      line("Hawker contract pilot — Example Air", "Costa Mesa, CA. Total: 1,500 - 3,500 hrs")
  ).jobs;
  assert.equal(inline[0].minHours, 1500);
  assert.equal(inline[0].band, "middle-time");

  const listed = parseIssueHtml(
    `<p>🔴 HIGH TIME | 2,001+ Hours</p>` +
      `<p><b>Hawker HS-125 Contract Pilot | STA Jets | Costa Mesa, CA</b></p>` +
      `<p>Total: 1,500 - 3,500 hrs</p>` +
      `<p>👉 <a href="https://example.com/jobs/hawker">Apply Here</a></p>`
  ).jobs;
  assert.equal(listed[0].minHours, 1500);
  assert.equal(listed[0].band, "middle-time");
});

test("a list without headings takes its band from the hours, or none", () => {
  const { jobs } = parseIssueHtml(
    `<p>Every opening this week.</p>` +
      line("Captain, Learjet 45 — Example Air", "Ypsilanti, MI (YIP)") +
      line("PIC, Global 5000 — Sample Jets", "Opa-locka, FL. 4,000 TT")
  );
  assert.deepEqual(jobs.map((job) => job.band), ["", "high-time"]);
});

test("a later recap keeps the band an earlier issue already assigned", () => {
  const jobs = uniqueJobs([
    {
      issueId: "old",
      issueDate: "2026-05-23T00:00:00Z",
      title: "Learjet 45 Captain",
      employer: "Kalitta Charters",
      seat: "Captain",
      aircraftFamilies: ["learjet"],
      applyUrl: "https://recruiting.paylocity.com/Recruiting/Jobs/Details/4121717",
      band: "high-time",
      bandLabel: "High Time",
      minHours: null,
      hoursText: "",
      requirements: [],
      notes: "you'll need 2,000+ total time",
      slug: "learjet-45-captain-kalitta-charters",
    },
    {
      issueId: "new",
      issueDate: "2026-12-17T00:00:00Z",
      title: "Captain, Learjet 45",
      employer: "Kalitta Charters",
      seat: "Captain",
      aircraftFamilies: ["learjet"],
      applyUrl: "https://recruiting.paylocity.com/recruiting/jobs/Details/4121717/Kalitta-Charters-LLC/Learjet-45-Captain",
      band: "",
      bandLabel: "",
      minHours: null,
      hoursText: "",
      requirements: [],
      notes: "",
      slug: "captain-learjet-45-kalitta-charters",
    },
  ]);
  assert.equal(jobs.length, 1);
  // The earlier listing states 2,000+ total time, so the band follows that minimum.
  assert.equal(jobs[0].minHours, 2000);
  assert.equal(jobs[0].band, "middle-time");
  assert.equal(jobs[0].bandLabel, "Middle Time");

  const moved = uniqueJobs([
    {
      issueId: "old",
      issueDate: "2026-05-23T00:00:00Z",
      title: "PC12 PIC",
      employer: "Cutter Aviation",
      seat: "Captain",
      aircraftFamilies: ["pc-12"],
      applyUrl: "https://cutteraviation.com/job-detail/?id=4161521",
      band: "middle-time",
      bandLabel: "Middle Time",
      slug: "pc12-pic-cutter-aviation",
    },
    {
      issueId: "new",
      issueDate: "2026-12-17T00:00:00Z",
      title: "PIC, PC-12",
      employer: "Cutter Aviation",
      seat: "Captain",
      aircraftFamilies: ["pc-12"],
      applyUrl: "https://recruiting.paylocity.com/recruiting/jobs/Details/4161521/Cutter-Holding-Co/PILOT---PC12-PIC",
      band: "",
      bandLabel: "",
      slug: "pic-pc-12-cutter-aviation",
    },
  ]);
  assert.equal(moved.length, 1);
  assert.equal(moved[0].band, "middle-time");
});

test("one posting reworded in a later issue is listed once", () => {
  const job = (issueId, issueDate, title, applyUrl, seat = "Captain") => ({
    issueId, issueDate, title, applyUrl, seat, employer: "Example Air", aircraftFamilies: ["learjet"], slug: title,
  });
  const jobs = uniqueJobs([
    job("b", "2026-12-20T00:00:00Z", "PIC, Learjet 45", "https://recruiting.paylocity.com/recruiting/jobs/Details/4121717/Example/Learjet"),
    job("a", "2026-05-20T00:00:00Z", "Learjet 45 Captain", "https://recruiting.paylocity.com/Recruiting/Jobs/Details/4121717"),
    job("a", "2026-05-20T00:00:00Z", "Learjet 45 SIC", "https://recruiting.paylocity.com/Recruiting/Jobs/Details/4121717", "First Officer"),
  ]);
  assert.deepEqual(jobs.map((item) => item.title), ["PIC, Learjet 45", "Learjet 45 SIC"]);
  assert.equal(jobs[0].issueDate, "2026-12-20T00:00:00Z");
});

test("Workday postings are checked at the address that answers without JavaScript", () => {
  assert.equal(
    checkUrl("https://acme.wd12.myworkdayjobs.com/en-US/Careers/details/Pilot_JR2685?q=pilot"),
    "https://acme.wd12.myworkdayjobs.com/wday/cxs/acme/Careers/job/Pilot_JR2685"
  );
  assert.equal(postingId("https://example.com/careers/"), "");
  assert.equal(postingId("https://example.com/careers/current-career-opportunities"), "");
  assert.equal(postingId("https://example.com/jobs/pic-citation-xls-3/"), "pic-citation-xls-3");
});

test("a page is open, closed, or unknown", () => {
  const base = { applyUrl: "https://example.com/jobs/12345", title: "Citation XLS SIC", status: 200 };
  const open = "<h1>Second in Command - Citation XLS</h1>";
  assert.equal(classify({ ...base, body: open }), "open");
  assert.equal(classify({ ...base, status: 404 }), "closed");
  assert.equal(classify({ ...base, status: 403 }), "unknown");
  assert.equal(classify({ ...base, status: 503 }), "unknown");
  assert.equal(classify({ ...base, body: open + "<p>This job is no longer available.</p>" }), "closed");
  assert.equal(classify({ ...base, body: open + "<script>var t='This job is no longer available'</script>" }), "open");
  assert.equal(classify({ ...base, body: "<div id=app></div>" }), "unknown");
  assert.equal(classify({ ...base, body: open, finalUrl: "https://example.com/jobs" }), "unknown");
  assert.equal(classify({ ...base, body: "FILLED - Citation XLS SIC" }), "closed");
  assert.equal(classify({ ...base, body: "<p>The job listing no longer exists.</p>" }), "closed");
  const paycom = { ...base, applyUrl: "https://www.paycomonline.net/v4/ats/web.php/portal/AB/jobs/12345" };
  assert.equal(classify({ ...paycom, body: open }), "unknown");
  assert.equal(classify({ ...paycom, body: open + '<script>{"datePosted":"2026-12-01"}</script>12345' }), "unknown");
  assert.equal(classify({ ...base, applyUrl: "https://example.com/careers", body: open }), "unknown");
});

test("a Paycom job is judged by the live detail API, not leftover JSON-LD", async () => {
  const fixture = (name) => readFile(new URL(`./fixtures/paycom/${name}`, import.meta.url), "utf8");
  const career = await fixture("career-page.html");
  const closedHtml = await fixture("job-closed.html");
  const openDetail = await fixture("job-open.json");
  const closedDetail = await fixture("job-closed.json");
  const portal = "4E8FCB0F31AC88147F0DB7B85238B354";
  const fetchFor = (detailStatus, detailBody) => async (url) => {
    if (String(url).includes("/career-page")) return { ok: true, status: 200, url, text: async () => career };
    if (String(url).includes("/jobs/")) return { ok: true, status: 200, url, text: async () => closedHtml };
    if (String(url).includes("/api/ats/job-postings/")) {
      return { ok: detailStatus < 300, status: detailStatus, url, text: async () => detailBody };
    }
    throw new Error(url);
  };
  const openJob = {
    title: "First Officer, Embraer Legacy 600",
    applyUrl: `https://www.paycomonline.net/v4/ats/web.php/portal/${portal}/jobs/413869`,
  };
  const closedJob = {
    title: "First Officer CRJ200",
    applyUrl: `https://www.paycomonline.net/v4/ats/web.php/portal/${portal}/jobs/372305`,
  };
  assert.equal(await checkJob(openJob, fetchFor(200, openDetail)), "open");
  assert.equal(await checkJob(closedJob, fetchFor(404, closedDetail)), "closed");
  assert.equal(await checkJob(closedJob, fetchFor(200, closedHtml)), "unknown");
  assert.equal(classify({ ...closedJob, status: 200, body: closedHtml }), "unknown");
});

test("a Phenom page is judged by its own data, not its hidden filled message", () => {
  const base = {
    applyUrl: "https://careers.flexjet.com/us/en/job/1286/First-Officer-United-States",
    title: "First Officer (home-based)",
    status: 200,
  };
  const page = (detail) =>
    `<p>We're sorry\u2026 the job you are trying to apply for has been filled.</p><script>var widgets = {"jobDetail":"job-detail"}; var ddo = {"jobDetail":${JSON.stringify(detail)},"next":{}};</script>`;
  const job = { jobId: "1286", title: "First Officer - United States", description: 'Braces } and "quotes" {' };
  const open = { status: 200, hits: 1, data: { job } };
  assert.equal(classify({ ...base, body: page(open) }), "open");
  assert.equal(classify({ ...base, body: page({ status: 200, hits: 0, data: {} }) }), "closed");
  assert.equal(classify({ ...base, body: page(open), status: 410 }), "closed");
  assert.equal(classify({ ...base, body: page({ ...open, data: { job: { ...job, jobId: "99" } } }) }), "unknown");
  assert.equal(classify({ ...base, body: page({ ...open, data: { job: { ...job, title: "Cabin Server" } } }) }), "unknown");
  assert.equal(classify({ ...base, body: page({ status: 500 }) }), "unknown");
  assert.equal(classify({ ...base, body: '<p>has been filled</p><script>{"jobDetail":{"status":200' }), "unknown");
});

test("a posting comes down after two closed days, and one bad day does not count", () => {
  const job = { issueDate: new Date(NOW - 5 * DAY).toISOString() };
  let entry = nextEntry(undefined, "closed", NOW);
  assert.ok(isListed(job, entry, NOW));
  entry = nextEntry(entry, "closed", NOW + 60 * 1000);
  assert.ok(isListed(job, entry, NOW), "two runs on one day count once");
  const down = nextEntry(entry, "closed", NOW + DAY);
  assert.ok(!isListed(job, down, NOW + DAY));
  assert.ok(isListed(job, nextEntry(down, "open", NOW + 2 * DAY), NOW + 2 * DAY), "a reopened posting returns");
});

test("old postings stay only while the employer page confirms them", () => {
  const job = { issueDate: new Date(NOW - 200 * DAY).toISOString() };
  assert.ok(!isListed(job, undefined, NOW), "an old unchecked one-off stays off the board");
  const staleUnknown = nextEntry(undefined, "unknown", NOW);
  assert.ok(!isListed(job, staleUnknown, NOW, { checkedThisRun: true }), "after 14 days an unverified one-off comes down");
  assert.ok(!isListed(job, staleUnknown, NOW), "an old unknown one-off stays off a rebuild that skipped the checker");
  const entry = nextEntry(undefined, "open", NOW);
  assert.ok(isListed(job, entry, NOW));
  const outage = nextEntry(entry, "unknown", NOW + 3 * DAY);
  assert.ok(isListed(job, outage, NOW + 3 * DAY));
  assert.ok(isListed(job, outage, NOW + 8 * DAY), "UNKNOWN alone does not remove a one-off inside 14 days");
  assert.ok(!isListed(job, outage, NOW + 15 * DAY, { checkedThisRun: true }));
});

test("a network failure is unknown, and dropped postings leave the file", async () => {
  const job = { title: "Pilot", applyUrl: "https://example.com/jobs/12345", seat: "", issueDate: new Date(NOW).toISOString() };
  const status = await refreshStatus([job], { gone: {} }, NOW, async () => { throw new Error("offline"); });
  assert.deepEqual(Object.keys(status), [statusKey(job)]);
  assert.equal(status[statusKey(job)].result, "unknown");
});
