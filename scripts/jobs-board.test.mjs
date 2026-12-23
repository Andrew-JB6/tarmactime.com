import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const jobsPage = await readFile(new URL("../jobs/index.html", import.meta.url), "utf8");
const jobsJs = await readFile(new URL("../jobs.js", import.meta.url), "utf8");
const home = await readFile(new URL("../index.html", import.meta.url), "utf8");
const criteria = await readFile(new URL("../criteria/index.html", import.meta.url), "utf8");
const issue = await readFile(new URL("../issue/from-vision-jets-to-king-airs-this-week-s-pilot-jobs/index.html", import.meta.url), "utf8");

test("jobs board ships a locked default and an unlock modal", () => {
  assert.match(jobsPage, /Subscribe free to reveal employer names and direct Sourced apply links/);
  assert.match(jobsPage, /id="jobs-unlock-modal"/);
  assert.match(jobsPage, /Unlock every operator/);
  assert.match(jobsPage, /Join free and unlock/);
  assert.match(jobsPage, /Already a subscriber\? Enter your email/);
  assert.doesNotMatch(jobsPage, /Employer Portal/);
  assert.doesNotMatch(jobsPage, /Create Company Account/);
  assert.match(jobsJs, /Unlock to apply/);
  assert.match(jobsJs, /is-locked/);
  assert.match(jobsJs, /tt_read_token|TarmacGate/);
  assert.match(jobsJs, /if \(unlocked\(\)\) parts\.push\(job\.employer\)/);
  assert.match(jobsPage, /class="pay-toggle"/);
  assert.match(jobsJs, /id="jobs-lock"/);
});

test("SEO landing pages and public issues stay unblurred", () => {
  assert.doesNotMatch(home, /Subscribe free to reveal employer names/);
  assert.doesNotMatch(criteria, /is-locked/);
  assert.match(issue, /class="job-employer"/);
  assert.doesNotMatch(issue, /Unlock to apply/);
  assert.match(issue, />Sourced</);
});

test("homepage hero drops the duplicate tagline and uses a short search placeholder", () => {
  assert.doesNotMatch(home, /class="kicker">Business aviation careers/);
  assert.match(home, /placeholder="Keyword, aircraft, base"/);
  assert.match(home, /hero-lede/);
});

test("homepage wires the local hero loop and poster", async () => {
  const { stat } = await import("node:fs/promises");
  const video = await stat(new URL("../assets/hero-tarmac-loop.mp4", import.meta.url));
  const poster = await stat(new URL("../assets/hero-tarmac-poster.jpg", import.meta.url));
  assert.equal(video.size, 387187);
  assert.equal(poster.size, 47439);
  assert.match(home, /class="hero-video"/);
  assert.match(home, /src="\/assets\/hero-tarmac-loop\.mp4"/);
  assert.match(home, /poster="\/assets\/hero-tarmac-poster\.jpg"/);
  assert.match(home, /src="\/assets\/hero-tarmac-poster\.jpg"/);
  assert.match(home, /src="\/home\.js"/);
  assert.doesNotMatch(home, /BUSINESS AVIATION CAREERS/);
});
