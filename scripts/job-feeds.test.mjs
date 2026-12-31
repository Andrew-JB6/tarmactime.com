import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { FETCHERS } from "./job-fetchers.mjs";
import { isPilotTitle, mergeFeedJobs, place, readFeedJobs } from "./job-feeds.mjs";
import { isListed } from "./job-status.mjs";
import { sourcedJob, uniqueJobs } from "./parse-issue.mjs";

const NOW = Date.parse("2027-01-02T18:00:00.000Z");
const feed = { id: "example", employer: "Example Air", type: "greenhouse", board: "example" };

const answer = (value, status = 200) => ({
  ok: status < 300,
  status,
  json: async () => value,
  text: async () => (typeof value === "string" ? value : JSON.stringify(value)),
});

const opening = (id, title, place = "Tampa, FL", content = "Total Time: 1,500 hours") => ({
  title,
  absolute_url: `https://job-boards.greenhouse.io/example/jobs/${id}`,
  location: { name: place },
  first_published: "2026-12-20T00:00:00Z",
  content,
});

const board = (...jobs) => async () => answer({ jobs });
const down = async () => answer("", 503);

async function site(t, files = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "feeds-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "scripts"));
  await mkdir(path.join(root, "data"));
  await writeFile(path.join(root, "scripts", "job-sources.json"), JSON.stringify({ feeds: [feed] }));
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(root, name), JSON.stringify(value));
  return root;
}

test("keeps pilot roles and leaves the rest", () => {
  for (const title of ["Captain, Phenom 300", "Second-in-Command", "Flight Instructor (CFI/CFII)", "Line Pilot", "PIC - King Air"]) {
    assert.ok(isPilotTitle(title), title);
  }
  for (const title of ["A&P Mechanic", "Flight Attendant", "Pilot Recruiter", "Drone Pilot", "Simulator Instructor Pilot", "Flight Scheduler", "Fire Captain", "Flight Nurse"]) {
    assert.ok(!isPilotTitle(title), title);
  }
});

test("places only United States openings", () => {
  assert.deepEqual(place({ city: "Tampa", state: "Florida" }), { location: "Tampa, FL", state: "FL" });
  assert.equal(place({ city: "Toronto", state: "ON" }), null);
  assert.equal(place({ city: "London", state: "", country: "GB" }), null);
  assert.equal(place({ city: "Anywhere" }), null);
  assert.deepEqual(place({}, { usOnly: true }), { location: "", state: "" });
});

test("a feed opening takes the shape of a sourced job", async (t) => {
  const root = await site(t);
  const jobs = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain, Citation XLS"), opening(2, "Avionics Technician")) });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].slug, "captain-citation-xls-example-air-tampa-fl");
  assert.equal(jobs[0].band, "middle-time");
  assert.equal(jobs[0].seat, "Captain");
  assert.equal(jobs[0].applyLabel, "Sourced");
  assert.equal(jobs[0].issueDate, "2027-01-02T18:00:00.000Z");
  assert.equal(jobs[0].feed, "example");
});

test("the slug and first-seen day stay, and a closed opening comes down", async (t) => {
  const root = await site(t);
  const first = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain"), opening(2, "Captain")) });
  const second = first.find((job) => job.applyUrl.endsWith("/2"));
  const later = await readFeedJobs(root, { fetch: true, now: NOW + 86_400_000, fetchImpl: board(opening(2, "Captain")) });
  assert.equal(later.length, 1);
  assert.equal(later[0].slug, second.slug);
  assert.equal(new Set(first.map((job) => job.slug)).size, 2);
  assert.equal(later[0].issueDate, "2027-01-02T18:00:00.000Z");
});

test("a failing feed keeps its last result, and an offline rebuild uses it without fetching", async (t) => {
  const root = await site(t);
  const first = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain")) });
  const failed = await readFeedJobs(root, { fetch: true, now: NOW + 86_400_000, fetchImpl: down });
  const unreadable = await readFeedJobs(root, { fetch: true, now: NOW + 86_400_000, fetchImpl: async () => answer({ oops: true }) });
  const offline = await readFeedJobs(root, {
    now: NOW,
    fetchImpl: () => {
      throw new Error("must not fetch");
    },
  });
  for (const jobs of [failed, unreadable, offline]) assert.deepEqual(jobs.map((job) => job.slug), first.map((job) => job.slug));
  const saved = JSON.parse(await readFile(path.join(root, "data", "feed-jobs.json"), "utf8"));
  assert.equal(saved.feeds.example.fetchedAt, "2027-01-02T18:00:00.000Z");
});

test("an opening already on the board keeps its page address and date", async (t) => {
  const url = "https://job-boards.greenhouse.io/example/jobs/1";
  const root = await site(t, {
    "data/jobs.json": { jobs: [{ slug: "old-address", applyUrl: url, issueDate: "2026-12-31T06:00:00.000Z" }] },
  });
  const [job] = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain")) });
  assert.equal(job.slug, "old-address");
  assert.equal(job.issueDate, "2026-12-31T06:00:00.000Z");
});

test("a job its feed still lists does not age out, and two closed checks still take it down", async (t) => {
  const root = await site(t);
  const [job] = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain")) });
  const muchLater = NOW + 90 * 86_400_000;
  const stillListed = { ...job, feedSeen: new Date(muchLater).toISOString() };
  assert.ok(isListed(stillListed, undefined, muchLater));
  assert.ok(!isListed(stillListed, { strikes: 2 }, muchLater));
  // The feed broke 90 days ago, so it no longer keeps the job up.
  assert.ok(!isListed(job, undefined, muchLater));
});

test("an opening whose list names no place stays on the board at the next refresh", async (t) => {
  const root = await site(t);
  const own = { id: "example", employer: "Example Air", type: "successfactors", host: "jobs.example.com" };
  await writeFile(path.join(root, "scripts", "job-sources.json"), JSON.stringify({ feeds: [own] }));
  const list = '<a class="jobTitle-link" href="/job/Teterboro-Captain-G600/123456/">Captain - G600</a>';
  const posting = '<meta itemprop="streetAddress" content="Teterboro, NJ, US, 07608"><span class="jobdescription">Total Time: 3,000 hours</span></div>';
  const fetchImpl = async (url) => answer(url.includes("/search/") ? list : posting);
  const [first] = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl });
  const [second] = await readFeedJobs(root, { fetch: true, now: NOW + 86_400_000, fetchImpl });
  assert.equal(first.location, "Teterboro, NJ");
  assert.deepEqual([second?.slug, second?.location, second?.minHours], [first.slug, "Teterboro, NJ", 3000]);
});

test("a Workgr8 opening waits until its posting page can be read", async (t) => {
  const root = await site(t);
  const own = { id: "example", employer: "Example Air", type: "workgr8", board: "example", usOnly: true };
  await writeFile(path.join(root, "scripts", "job-sources.json"), JSON.stringify({ feeds: [own] }));
  const sitemap = "<loc>https://example.workgr8.com/jobs/12/helicopter-pilot-ec135</loc>";
  const fetchImpl = async (url) => (url.endsWith("sitemap.xml") ? answer(sitemap) : answer("", 503));
  assert.deepEqual(await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl }), []);
});

test("two ADP postings from one career center stay separate", () => {
  const url = (id) => `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=aaaa&ccId=19000101_000001&jobId=${id}`;
  const entry = { employer: "Example Air", title: "Captain", added: "2027-01-01T00:00:00.000Z" };
  const jobs = uniqueJobs([
    sourcedJob({ ...entry, applyUrl: url(1), slug: "a" }),
    { ...sourcedJob({ ...entry, title: "Captain, Lear 45", applyUrl: url(2), slug: "b" }), issueId: "post_1" },
  ]);
  assert.equal(jobs.length, 2);
});

test("Paylocity: reads the list, then the posting", async () => {
  const page = `<script>window.pageData = {"Jobs":[{"JobId":7,"JobTitle":"Captain","PublishedDate":"2026-12-01","JobLocation":{"City":"Reno","State":"NV","Country":"USA"}}]};\n</script>`;
  const detail = `<script type="application/ld+json">{"@type":"JobPosting","description":"3,000 hours total time","baseSalary":{"value":{"unitText":"YEAR","minValue":90000,"maxValue":120000}}}</script>`;
  const fetchImpl = async (url) => answer(url.includes("/All/") ? page : detail);
  const [job] = await FETCHERS.paylocity.list({ board: "x" }, fetchImpl);
  assert.equal(job.url, "https://recruiting.paylocity.com/Recruiting/Jobs/Details/7");
  assert.deepEqual(await FETCHERS.paylocity.detail(job, {}, fetchImpl), { description: "3,000 hours total time", payMin: 90000, payMax: 120000 });
  await assert.rejects(FETCHERS.paylocity.list({ board: "x" }, async () => answer("<p>blocked</p>")));
});

test("Workday: pages through the search and reads a coded location", async () => {
  const site = { host: "acme.wd1.myworkdayjobs.com", site: "Careers" };
  const rows = Array.from({ length: 23 }, (_, n) => ({ title: "Pilot", externalPath: `/job/Reno/Pilot_R-${n}` }));
  const fetchImpl = async (url, options) => {
    if (options.method === "POST") {
      const { offset } = JSON.parse(options.body);
      return answer({ total: offset ? 0 : rows.length, jobPostings: rows.slice(offset, offset + 20) });
    }
    return answer({ jobPostingInfo: { jobDescription: "x", location: "US-NV-Reno", country: { descriptor: "United States of America" } } });
  };
  const jobs = await FETCHERS.workday.list(site, fetchImpl);
  assert.equal(jobs.length, 23);
  const detail = await FETCHERS.workday.detail(jobs[0], site, fetchImpl);
  assert.deepEqual([detail.city, detail.state], ["Reno", "NV"]);
});

test("every configured feed is complete and uses a supported system", async () => {
  const config = JSON.parse(await readFile(new URL("./job-sources.json", import.meta.url), "utf8"));
  assert.equal(new Set(config.feeds.map((item) => item.id)).size, config.feeds.length);
  for (const item of config.feeds) {
    assert.ok(item.id && item.employer && FETCHERS[item.type], item.id);
    assert.doesNotMatch(JSON.stringify(item), /flighthired|bizjetjobs|linkedin|indeed|ziprecruiter/i);
  }
  for (const operator of config.operators) assert.ok(operator.name && operator.result && operator.lastChecked, operator.name);
});

test("a newsletter card with the feed's address merges into the feed job", () => {
  const added = "2027-01-01T00:00:00.000Z";
  const url = "https://recruiting.paylocity.com/Recruiting/Jobs/Details/4030442";
  const fed = { ...sourcedJob({ employer: "Example Air", title: "Pilot Challenger 350", applyUrl: url, slug: "a", added }), feed: "x" };
  const letter = { ...sourcedJob({ employer: "Example Air", title: "PIC, Challenger 350", applyUrl: `${url}/Example/Pilot`, slug: "b", added }), issueId: "post_1" };
  const jobs = uniqueJobs([fed, letter]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].slug, "a");
  // A later issue does not make the board forget that the feed still lists the job.
  const newer = uniqueJobs([fed, { ...letter, issueDate: "2027-01-05T00:00:00.000Z" }]);
  assert.deepEqual([newer.length, newer[0].feed], [1, "x"]);
});

test("a hand-checked opening stands over the same posting from a feed", () => {
  const entry = { employer: "Example Air", title: "Captain", applyUrl: "https://x.example/job/A%28B%29/1/", added: "2027-01-01T00:00:00.000Z" };
  const jobs = mergeFeedJobs(
    [sourcedJob({ ...entry, slug: "mine" })],
    [{ ...sourcedJob({ ...entry, applyUrl: "https://x.example/job/A(B)/1", slug: "theirs" }), feed: "x", feedSeen: entry.added }]
  );
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].slug, "mine");
  assert.equal(jobs[0].feed, "x");
});
