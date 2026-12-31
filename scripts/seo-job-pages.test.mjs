import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { hasPostalPlace, jobEmploymentType, jobPostingLd, jobValidThrough } from "./generate-site.mjs";
import { CONFIRMED_GRACE_DAYS, UNCONFIRMED_DAYS } from "./job-status.mjs";

const jobsPage = await readFile(new URL("../jobs/index.html", import.meta.url), "utf8");
const sitemap = await readFile(new URL("../sitemap.xml", import.meta.url), "utf8");
const board = JSON.parse(await readFile(new URL("../data/jobs.json", import.meta.url), "utf8"));
const lastmod = JSON.parse(await readFile(new URL("../data/page-lastmod.json", import.meta.url), "utf8"));

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) =>
    JSON.parse(match[1])
  );
}

test("jobs board ships static cards instead of a loading placeholder", () => {
  assert.doesNotMatch(jobsPage, /Loading postings/);
  assert.match(jobsPage, /<!-- jobs-board:start -->/);
  assert.equal((jobsPage.match(/class="job-card home-job-card"/g) || []).length, board.jobs.length);
  assert.match(jobsPage, new RegExp(`${board.jobs.length} posting`));
  for (const job of board.jobs) {
    assert.match(jobsPage, new RegExp(`href="/jobs/${job.slug}/"`), job.slug);
    assert.match(jobsPage, /href="https?:\/\//);
  }
});

test("each open job has a page, a Sourced link, and JobPosting markup when a place is listed", async () => {
  assert.ok(board.jobs.length > 0);
  for (const job of board.jobs) {
    const html = await readFile(new URL(`../jobs/${job.slug}/index.html`, import.meta.url), "utf8");
    assert.match(html, new RegExp(`<link rel="canonical" href="https://tarmactime.com/jobs/${job.slug}/"`));
    assert.match(html, />Sourced</);
    assert.match(html, />Sourced</);
    assert.ok(html.includes(job.applyUrl.replace(/&/g, "&amp;")) || html.includes(job.applyUrl), job.slug);
    assert.match(sitemap, new RegExp(`<loc>https://tarmactime.com/jobs/${job.slug}/</loc>`));
    const posting = jsonLdBlocks(html).find((block) => block["@type"] === "JobPosting");
    if (!hasPostalPlace(job)) {
      assert.equal(posting, undefined, job.slug);
      continue;
    }
    assert.ok(posting, job.slug);
    assert.equal(posting.url, `https://tarmactime.com/jobs/${job.slug}/`);
    assert.equal(posting.title, job.title);
    assert.equal(posting.hiringOrganization.name, job.employer);
    assert.equal(posting.employmentType, jobEmploymentType(job));
    assert.ok(posting.description.length > job.title.length, job.slug);
    assert.ok(posting.validThrough, job.slug);
    assert.notEqual(posting.validThrough.slice(0, 10), "");
    if (job.payMin != null && job.payUnit !== "bonus") {
      assert.equal(posting.baseSalary.value.minValue, job.payMin);
    } else {
      assert.equal(posting.baseSalary, undefined);
    }
    assert.equal(posting.jobLocation["@type"], "Place");
  }
});

test("sitemap lastmod is stored per URL and is not one shared issue date", () => {
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)];
  assert.ok(urls.length > 20);
  for (const [, loc, day] of urls) {
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/, loc);
    assert.equal(lastmod[loc].lastmod, day, loc);
    assert.match(lastmod[loc].hash, /^[a-f0-9]{64}$/, loc);
  }
});

test("employer-listing overrides fill only missing hours and locations", async () => {
  const { applyJobOverrides, readJobOverrides } = await import("./generate-site.mjs");
  const overrides = await readJobOverrides(new URL("../", import.meta.url).pathname);
  const filled = applyJobOverrides(
    [
      { slug: "sic-falcon-2000-easy-jet-linx", band: "", minHours: null, hoursText: "", location: "Teterboro, NJ" },
      { slug: "hawker-hs-125-contract-pilot-sta-jets", band: "high-time", location: "", state: "" },
      { slug: "already-set", band: "low-time", minHours: 500, hoursText: "500 TT", location: "Mesa, AZ", state: "AZ" },
    ],
    {
      ...overrides,
      "already-set": { hoursText: "9,999 hours", minHours: 9999, location: "Nowhere", state: "ZZ" },
    }
  );
  assert.equal(filled[0].minHours, 2500);
  assert.equal(filled[0].band, "high-time");
  assert.equal(filled[1].location, "Costa Mesa, CA");
  assert.equal(filled[1].state, "CA");
  assert.equal(filled[2].hoursText, "500 TT");
  assert.equal(filled[2].location, "Mesa, AZ");
});

test("validThrough follows the link-check window, not issue date plus 21 days", () => {
  const job = { issueDate: "2026-12-01T00:00:00.000Z" };
  const confirmed = jobValidThrough(job, { lastOpen: "2026-12-28T00:00:00.000Z" });
  const unconfirmed = jobValidThrough(job, {});
  assert.equal(confirmed.slice(0, 10), "2027-01-04");
  assert.equal(unconfirmed.slice(0, 10), "2027-01-15");
  assert.equal(CONFIRMED_GRACE_DAYS, 7);
  assert.equal(UNCONFIRMED_DAYS, 45);
  const remote = jobPostingLd({
    slug: "remote-pilot",
    title: "Pilot",
    employer: "Example Air",
    location: "",
    state: "",
    notes: "Remote work from home",
    issueDate: job.issueDate,
    requirements: [],
  });
  assert.equal(remote.jobLocationType, "TELECOMMUTE");
  assert.equal(remote.applicantLocationRequirements.name, "USA");
  assert.equal(
    jobPostingLd({
      slug: "no-place",
      title: "Pilot",
      employer: "Example Air",
      location: "",
      state: "",
      notes: "",
      issueDate: job.issueDate,
      requirements: [],
    }),
    null
  );
});
