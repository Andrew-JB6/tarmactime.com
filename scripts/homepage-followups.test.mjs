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
  assert.match(home, /Pick your flight time\. Go straight to the employer\./);
  assert.match(home, /Every posting and employer link is open\. No locks\. No paywalls\. No forced sign-ups\./);
  assert.match(home, /Pick your flight time/);
  assert.match(home, /Nothing is locked/);
  assert.match(home, /Straight to the employer/);
  assert.doesNotMatch(home, /Three steps from search to application/);
  assert.doesNotMatch(home, /home-about-how|home-how-steps|home-step-card|id="how"/);
  assert.doesNotMatch(css, /home-about-how|home-how-steps|home-step-card/);
  assert.doesNotMatch(generateSite, /Three steps from search to application|home-about-how/);
});

test("homepage browse stays on flight time, with uncounted CTAs the generator will not refill", () => {
  assert.match(home, /<h2 id="browse-heading">Browse by flight time<\/h2>/);
  assert.match(home, /<a class="btn btn-gold" href="\/jobs\/">View all pilot jobs →<\/a>/);
  assert.match(home, /<a class="text-link home-section-link" href="\/jobs\/">Browse all roles →<\/a>/);
  assert.doesNotMatch(home, /Browse by flight time &amp; aircraft|aircraft families|home-quick-browse|aircraft:start/);
  assert.doesNotMatch(home, /View all \d+ pilot jobs|Browse all \d+ roles|All \d+ aircraft/);
  assert.doesNotMatch(home, /<strong>\d+<\/strong> open roles/);
  assert.doesNotMatch(home, /\d+ open roles/);
  assert.doesNotMatch(generateSite, /View all |Browse all|aircraft:start|HOME_PILL_FAMILIES|open roles/);
  const bandsAt = home.indexOf('id="bands"');
  const aboutAt = home.indexOf('id="about"');
  const featuredAt = home.indexOf('id="featured-jobs"');
  assert.ok(bandsAt > 0 && bandsAt < aboutAt && aboutAt < featuredAt);
});

test("jet intro plays on every homepage load and then locks to #home-start", () => {
  assert.doesNotMatch(home, /tarmac-intro-seen|intro-skipped|Skip intro|Scroll to take off|skip-intro|takeoff-cue/);
  assert.doesNotMatch(homeJs, /tarmac-intro-seen|intro-skipped|sessionStorage/);
  assert.doesNotMatch(navJs, /tarmac-intro-seen|sessionStorage/);
  assert.match(css, /html\.intro-complete \.takeoff-intro/);
  assert.match(homeJs, /HOLD_MS = 2500/);
  assert.match(homeJs, /holdTimer = window\.setTimeout\(startIntroMotion, HOLD_MS\)/);
  assert.match(homeJs, /function finishIntro\(/);
  assert.match(homeJs, /root\.classList\.add\("intro-complete"\)/);
  assert.match(homeJs, /location\.reload\(\)/);
  assert.match(homeJs, /^    loadTakeoff\(\);$/m);
  assert.match(homeJs, /video\.addEventListener\("ended", finishIntro\)/);
  assert.match(home, /<a class="nav-brand" href="\/"/);
  assert.doesNotMatch(home, /nav-mark/);
  assert.doesNotMatch(home, /Direct operator listings|About Tarmac Time|Live board preview|>Explore</);
  assert.doesNotMatch(home, /Unlocked employer names and direct Sourced apply links/);
  assert.doesNotMatch(home, /Direct operator listing|Pay not listed|Base not listed|home-job-hours/);
  assert.match(generateSite, /renderJobCard\(job, \{ reveal: true \}\)/);
  assert.doesNotMatch(generateSite, /Direct operator listing/);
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
  assert.ok(board.jobs.some((job) => job.band === "low-time"));
});

test("one pill style covers every Sourced button", () => {
  const rule = css.match(/\n\.home-job-footer \.home-job-apply \{([\s\S]*?)\n\}/)[1];
  assert.match(rule, /border: 1px solid var\(--gold\);/);
  assert.match(rule, /border-radius: 999px;/);
  assert.match(rule, /background: transparent;/);
  assert.match(rule, /\n  color: var\(--gold\);/);
  assert.match(rule, /transition: background-color 0\.2s ease, color 0\.2s ease;/);
  const filled = css.match(/\.home-job-apply:hover,\n[^{]*:focus-visible,\n[^{]*:active \{([\s\S]*?)\}/)[1];
  assert.match(filled, /background: var\(--gold\);\s*color: var\(--ink\);/);
  assert.match(css, /--gold: #c9a24a;/);
  assert.match(css, /--ink: #0b0b0b;/);
});
