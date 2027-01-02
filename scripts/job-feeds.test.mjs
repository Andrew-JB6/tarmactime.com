import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { FETCHERS, politeFetch } from "./job-fetchers.mjs";
import { feedDropUnsafe, isPilotTitle, mergeFeedJobs, missingFromSuccessfulFeed, place, readFeedJobs } from "./job-feeds.mjs";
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

test("a successful feed drops a missing job, and a bad fetch never mass-deletes", async (t) => {
  const root = await site(t);
  const first = await readFeedJobs(root, {
    fetch: true,
    now: NOW,
    fetchImpl: board(opening(1, "Captain"), opening(2, "Captain"), opening(3, "Captain"), opening(4, "Captain")),
  });
  assert.equal(first.length, 4);
  const emptied = await readFeedJobs(root, { fetch: true, now: NOW + 86_400_000, fetchImpl: board() });
  assert.equal(emptied.length, 4, "0 jobs after a previous success keeps the saved list");
  const halved = await readFeedJobs(root, {
    fetch: true,
    now: NOW + 2 * 86_400_000,
    fetchImpl: board(opening(1, "Captain")),
  });
  assert.equal(halved.length, 4, "a drop of more than 50% keeps the saved list");
  const modest = await readFeedJobs(root, {
    fetch: true,
    now: NOW + 3 * 86_400_000,
    fetchImpl: board(opening(1, "Captain"), opening(2, "Captain"), opening(3, "Captain")),
  });
  assert.equal(modest.length, 3);
  const saved = JSON.parse(await readFile(path.join(root, "data", "feed-jobs.json"), "utf8"));
  assert.equal(saved.feeds.example.lastSuccessCount, 3);
  assert.ok(saved.feeds.example.lastSuccessAt);
  assert.equal(feedDropUnsafe(4, 0), "returned 0 jobs");
  assert.ok(feedDropUnsafe(4, 1));
  assert.equal(feedDropUnsafe(4, 2), "");
  assert.ok(
    missingFromSuccessfulFeed(
      { applyUrl: "https://job-boards.greenhouse.io/example/jobs/4", employer: "Example Air", feed: "example" },
      [feed],
      saved
    )
  );
  assert.ok(
    !missingFromSuccessfulFeed(
      { applyUrl: "https://job-boards.greenhouse.io/example/jobs/4", employer: "Example Air" },
      [feed],
      saved
    ),
    "a one-off is not taken down just because the employer also has a feed"
  );
});

test("a job its feed still lists does not age out, and two closed checks still take it down", async (t) => {
  const root = await site(t);
  const [job] = await readFeedJobs(root, { fetch: true, now: NOW, fetchImpl: board(opening(1, "Captain")) });
  const muchLater = NOW + 90 * 86_400_000;
  assert.ok(isListed(job, undefined, muchLater));
  assert.ok(!isListed(job, { strikes: 2 }, muchLater));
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

test("Paycom: reads the live list and ignores a closed HTML page", async () => {
  const fixture = (name) => readFile(new URL(`./fixtures/paycom/${name}`, import.meta.url), "utf8");
  const career = await fixture("career-page.html");
  const list = JSON.parse(await fixture("job-list.json"));
  const open = JSON.parse(await fixture("job-open.json"));
  const closed = JSON.parse(await fixture("job-closed.json"));
  const fetchImpl = async (url, options = {}) => {
    if (String(url).includes("/career-page")) return answer(career);
    if (String(url).includes("/job-posting-previews/search")) {
      assert.equal(options.headers.Authorization, "test-jwt");
      assert.equal(JSON.parse(options.body).filtersForQuery.sortOption, "");
      return answer(list);
    }
    if (String(url).includes("/job-postings/413869")) return answer(open);
    if (String(url).includes("/job-postings/372305")) return answer(closed, 404);
    throw new Error(url);
  };
  const feed = { portal: "4E8FCB0F31AC88147F0DB7B85238B354", employer: "Contour Aviation", usOnly: true };
  const jobs = await FETCHERS.paycom.list(feed, fetchImpl);
  assert.equal(jobs.length, 3);
  assert.equal(jobs[0].url, "https://www.paycomonline.net/v4/ats/web.php/portal/4E8FCB0F31AC88147F0DB7B85238B354/jobs/413869");
  assert.deepEqual([jobs[0].city, jobs[0].state], ["Smyrna", "TN"]);
  const detail = await FETCHERS.paycom.detail(jobs[0], feed, fetchImpl);
  assert.equal(detail.city, "Smyrna");
  assert.equal(detail.state, "TN");
  assert.equal(detail.payMin, 36000);
  assert.match(detail.description, /1,000 hours/);
  assert.match(detail.description, /500 hours PIC/);
  await assert.rejects(FETCHERS.paycom.detail({ id: "372305" }, feed, fetchImpl));
  await assert.rejects(FETCHERS.paycom.list(feed, async () => answer("<p>blocked</p>")));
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

test("waits and asks again when Paylocity or Workday limit the rate", async () => {
  const waits = [];
  const sleep = async (ms) => waits.push(ms);
  let calls = 0;
  const limited = politeFetch(async () => answer("", (calls += 1) < 3 ? 429 : 200), { sleep });
  assert.equal((await limited("https://recruiting.paylocity.com/recruiting/jobs/All/x")).status, 200);
  assert.deepEqual(waits.slice(0, 2), [10000, 30000]);

  // Once a host has stayed limited, the next request is not waited on again.
  waits.length = 0;
  const closed = politeFetch(async () => answer("", 429), { sleep });
  assert.equal((await closed("https://a.wd1.myworkdayjobs.com/x")).status, 429);
  assert.equal((await closed("https://b.wd5.myworkdayjobs.com/y")).status, 429);
  assert.deepEqual(waits.filter((ms) => ms >= 10000), [10000, 30000, 60000]);

  // Other hosts are left alone.
  waits.length = 0;
  await closed("https://api.lever.co/v0/postings/x");
  assert.deepEqual(waits, []);
});
