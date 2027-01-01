import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { sourcedJob, uniqueJobs } from "./parse-issue.mjs";
import { jobDatePosted, stillTaking } from "./generate-site.mjs";

const entry = {
  employer: "Example Air",
  title: "Captain, Gulfstream G280",
  location: "Tampa, FL",
  state: "FL",
  minHours: 3500,
  hoursText: "3,500 TT",
  requirements: ["1,500 hours PIC"],
  payMin: 200000,
  payMax: 270000,
  applyUrl: "https://example.com/jobs/12345/",
  slug: "captain-gulfstream-g280-example-air-tampa-fl",
  added: "2026-12-31T06:00:00.000Z",
  posted: "2026-12-15",
};

test("a sourced job has the same fields as a job read from an issue", () => {
  const job = sourcedJob(entry);
  assert.equal(job.band, "high-time");
  assert.equal(job.seat, "Captain");
  assert.deepEqual(job.aircraftFamilies, ["gulfstream"]);
  assert.equal(job.payText, "$200,000–$270,000/year");
  assert.equal(job.applyLabel, "Sourced");
  assert.equal(jobDatePosted(job), "2026-12-15");
});

test("values the employer does not state stay empty", () => {
  const job = sourcedJob({ ...entry, minHours: undefined, hoursText: undefined, payMin: undefined, payMax: undefined });
  assert.equal(job.band, "");
  assert.equal(job.payText, "");
  assert.equal(job.minHours, null);
});

test("two Paycom postings from one employer stay separate", () => {
  const portal = "https://www.paycomonline.net/v4/ats/web.php/portal/5B38AB21689247C295AB4151C7710C07/jobs/";
  const jobs = uniqueJobs([
    sourcedJob({ ...entry, applyUrl: `${portal}174524` }),
    { ...sourcedJob({ ...entry, title: "Captain, Gulfstream G450", slug: "other", applyUrl: `${portal}172148` }), issueId: "post_1" },
  ]);
  assert.equal(jobs.length, 2);
});

test("a job an issue lists later keeps its sourced page address", () => {
  const sourced = sourcedJob(entry);
  const later = { ...sourced, title: "Captain, G280", slug: "captain-g280", id: "captain-g280", issueId: "post_1", issueDate: "2027-01-05T16:00:00.000Z" };
  const jobs = uniqueJobs([sourced, later]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].slug, entry.slug);
});

test("four seats on one employer form stay separate", () => {
  const applyUrl = "https://www.baker-aviation.com/";
  const jobs = uniqueJobs([
    sourcedJob({ ...entry, employer: "Baker Aviation", title: "Citation Type Rated X PIC", slug: "citation-pic", applyUrl }),
    sourcedJob({ ...entry, employer: "Baker Aviation", title: "Challenger 300 PIC", slug: "challenger-pic", applyUrl }),
    sourcedJob({ ...entry, employer: "Baker Aviation", title: "Citation X Type Rated SIC", slug: "citation-sic", applyUrl }),
    sourcedJob({ ...entry, employer: "Baker Aviation", title: "Challenger 300 Type Rated SIC", slug: "challenger-sic", applyUrl }),
  ]);
  assert.equal(jobs.length, 4);
});

test("every sourced entry names the employer, links to it once, and never to a job board", async () => {
  const { jobs } = JSON.parse(await readFile(new URL("../data/sourced-jobs.json", import.meta.url), "utf8"));
  assert.equal(new Set(jobs.map((job) => job.slug)).size, jobs.length);
  // One employer form can list several seats. The same address is allowed when the titles differ.
  assert.equal(new Set(jobs.map((job) => `${job.applyUrl}\n${job.title}`)).size, jobs.length);
  for (const job of jobs) {
    assert.ok(job.employer && job.title && job.slug, job.applyUrl);
    assert.match(job.applyUrl, /^https:\/\//);
    assert.doesNotMatch(job.applyUrl, /flighthired|bizjetjobs|aeroscout|linkedin|indeed|ziprecruiter|flyhire|bestpilotjobs/i);
    assert.ok(!Number.isNaN(Date.parse(job.added)), job.slug);
  }
});

test("an opening comes down after the employer's last day to apply", () => {
  const closing = { ...entry, closes: "2027-01-06" };
  assert.ok(stillTaking(closing, Date.parse("2027-01-06T23:00:00Z")));
  assert.ok(!stillTaking(closing, Date.parse("2027-01-08T19:15:00Z")));
  assert.ok(stillTaking(entry, Date.parse("2030-01-01T00:00:00Z")));
});
