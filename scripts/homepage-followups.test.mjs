import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (rel) => readFile(new URL(`../${rel}`, import.meta.url), "utf8");
const home = await read("index.html");
const homeJs = await read("home.js");
const navJs = await read("nav.js");
const jobsJs = await read("jobs.js");
const css = await read("styles.css");
const generateSite = await read("scripts/generate-site.mjs");
const board = JSON.parse(await read("data/jobs.json"));

test("homepage drops the three-step section and keeps What is Tarmac Time", () => {
  assert.match(home, /<h2 id="about-heading">What is Tarmac Time\?<\/h2>/);
  assert.match(home, /Direct employer links/);
  assert.match(home, /Built for every time band/);
  assert.match(home, /Free email alerts, optional/);
  assert.doesNotMatch(home, /Three steps from search to application/);
  assert.doesNotMatch(home, /home-about-how|home-how-steps|home-step-card|id="how"/);
  assert.doesNotMatch(css, /home-about-how|home-how-steps|home-step-card/);
  assert.doesNotMatch(generateSite, /Three steps from search to application|home-about-how/);
});

test("Browse all roles stays uncounted in HTML and the refresh generator", () => {
  assert.match(home, /<a class="text-link home-section-link" href="\/jobs\/">Browse all roles →<\/a>/);
  assert.doesNotMatch(home, /Browse all \d+ roles/);
  assert.doesNotMatch(generateSite, /Browse all/);
  assert.match(generateSite, /\(View all \)\\d\+\( pilot jobs\)/);
});

test("jet intro plays once per session and return visits skip it before paint", () => {
  assert.match(home, /sessionStorage\.getItem\("tarmac-intro-seen"\)/);
  assert.match(home, /classList\.add\("intro-skipped"\)/);
  assert.match(css, /html\.intro-skipped \.takeoff-intro/);
  assert.match(homeJs, /sessionStorage\.setItem\(INTRO_SEEN_KEY, "1"\)/);
  assert.match(homeJs, /introSkipped/);
  assert.match(homeJs, /if \(introSkipped\) \{[\s\S]*?applyIntroSkip\(\);[\s\S]*?\} else if \(reduce\)/);
  assert.match(homeJs, /preloadFrames\(\);/);
  assert.match(navJs, /sessionStorage\.setItem\("tarmac-intro-seen", "1"\)/);
  assert.match(navJs, /home-page/);
  assert.match(homeJs, /a\.nav-brand\[href="\/"\]/);
  assert.match(home, /<a class="nav-brand" href="\/"/);
});

test("homepage has no search bar and jobs board still filters by band query params", async () => {
  const jobsPage = await read("jobs/index.html");
  assert.doesNotMatch(home, /home-jobs-search|id="home-jobs-search"|Search jobs|All flight times/);
  assert.doesNotMatch(home, /<form class="search-bar/);
  assert.doesNotMatch(homeJs, /home-jobs-search/);
  assert.doesNotMatch(css, /home-jobs-search|home-start-panel \.search-bar/);
  assert.match(css, /\.search-bar \{/);
  assert.match(jobsPage, /id="jobs-filters"/);
  assert.match(jobsPage, /placeholder="Title, employer, ICAO"/);
  assert.match(jobsJs, /state\.band = normalizeBand\(p\.get\("band"\) \|\| ""\)/);
  assert.match(jobsJs, /if \(state\.band && job\.band !== state\.band\) return false/);
  assert.equal(board.jobs.filter((job) => job.band === "low-time").length, 39);
});
