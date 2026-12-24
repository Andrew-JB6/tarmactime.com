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

test("homepage search can filter by flight time alone and option values match jobs.json", () => {
  const form = home.match(/<form class="search-bar home-jobs-search"[\s\S]*?<\/form>/)[0];
  assert.match(form, /id="home-jobs-search"/);
  assert.match(form, /action="\/jobs\/"/);
  assert.match(form, /method="get"/);
  assert.doesNotMatch(form, /\srequired\b/);
  assert.match(homeJs, /home-jobs-search/);
  assert.match(homeJs, /if \(band\) params\.set\("band", band\)/);
  assert.match(homeJs, /location\.href = "\/jobs\/"/);

  const bands = [...form.matchAll(/<select name="band"[\s\S]*?<\/select>/g)][0][0];
  const aircraft = [...form.matchAll(/<select name="aircraft"[\s\S]*?<\/select>/g)][0][0];
  const bandValues = [...bands.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
  const aircraftValues = [...aircraft.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
  const jobBands = new Set(board.jobs.map((job) => job.band));
  const jobFamilies = new Set(board.jobs.flatMap((job) => job.aircraftFamilies || []));
  assert.deepEqual(bandValues, ["low-time", "middle-time", "high-time"]);
  for (const value of bandValues) assert.ok(jobBands.has(value), value);
  for (const value of aircraftValues) assert.ok(jobFamilies.has(value), value);
  assert.match(jobsJs, /state\.band = normalizeBand\(p\.get\("band"\) \|\| ""\)/);
  assert.match(jobsJs, /if \(state\.band && job\.band !== state\.band\) return false/);
});
