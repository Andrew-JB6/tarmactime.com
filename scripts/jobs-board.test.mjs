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
  assert.match(jobsPage, /id="jobs-empty-unlock"[^>]*>Unlock to search employers</);
  assert.match(jobsJs, /getElementById\("job-empty"\)\.addEventListener\("click"/);
  assert.match(jobsJs, /emptyUnlock\.hidden = unlocked\(\)/);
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
  assert.match(home, /placeholder="Title, employer, ICAO"/);
  assert.match(home, /hero-lede/);
});

test("homepage wires the takeoff frames and posters", async () => {
  const { readdir, stat } = await import("node:fs/promises");
  const frames = (await readdir(new URL("../assets/takeoff", import.meta.url))).sort();
  assert.equal(frames.length, 62);
  assert.equal(frames[0], "f-001.webp");
  assert.equal(frames[61], "f-062.webp");
  for (const name of frames) {
    const info = await stat(new URL(`../assets/takeoff/${name}`, import.meta.url));
    assert.ok(info.size > 1000, name);
  }
  const webp = await stat(new URL("../assets/takeoff-poster.webp", import.meta.url));
  const jpg = await stat(new URL("../assets/takeoff-poster.jpg", import.meta.url));
  assert.equal(webp.size, 20150);
  assert.equal(jpg.size, 59803);
  assert.match(home, /class="takeoff-intro"/);
  assert.match(home, /class="takeoff-canvas"/);
  assert.match(home, /srcset="\/assets\/takeoff-poster\.webp"/);
  assert.match(home, /srcset="\/assets\/takeoff\/f-028\.webp"/);
  assert.match(home, /src="\/assets\/takeoff-poster\.jpg"/);
  assert.match(home, /id="home-start"/);
  assert.match(home, /href="#home-start"/);
  assert.match(home, /src="\/home\.js"/);
  assert.doesNotMatch(home, /hero-tarmac-loop\.mp4/);
  assert.doesNotMatch(home, /hero-tarmac-poster\.jpg/);
  assert.doesNotMatch(home, /BUSINESS AVIATION CAREERS/);
  const homeJs = await (await import("node:fs/promises")).readFile(new URL("../home.js", import.meta.url), "utf8");
  assert.match(homeJs, /\/assets\/takeoff\/f-/);
  assert.match(homeJs, /FRAME_COUNT = 62/);
  assert.match(homeJs, /TAXI_END = 27/);
  assert.match(homeJs, /TAXI_MS = 1500/);
  assert.match(homeJs, /FADE_START = 0\.65/);
  assert.match(homeJs, /targetFrame = TAXI_END \+ progress \* \(FRAME_COUNT - 1 - TAXI_END\)/);
  assert.doesNotMatch(homeJs, /canvas\.style\.opacity/);
  assert.doesNotMatch(homeJs, /cutout|vortices|empty-runway/);
});

test("homepage leads with jobs-first intro, unlocked featured cards, and secondary newsletter", () => {
  const startIdx = home.indexOf('id="home-start"');
  const endIdx = home.indexOf("</main>");
  const homeBody = home.slice(startIdx, endIdx);
  assert.match(homeBody, /Pilot jobs, sourced straight from the operator\./);
  assert.match(homeBody, /href="\/jobs\/"[^>]*>Browse 93 open roles</);
  assert.match(homeBody, /href="\/operators\/"[^>]*>Explore 83 operators</);
  assert.equal((homeBody.match(/class="job-card home-job-card/g) || []).length, 6);
  assert.doesNotMatch(homeBody, /is-locked|Unlock to apply/);
  assert.doesNotMatch(homeBody, /href="\/(archive|issue|issues|contract-jobs)\//);
  assert.ok(homeBody.indexOf('id="featured-jobs"') < homeBody.indexOf('id="join"'));
  assert.ok(homeBody.indexOf('id="how"') < homeBody.indexOf('id="join"'));
  assert.match(homeBody, /<label for="first-name">First name<\/label>/);
  assert.doesNotMatch(homeBody, /Optional<\/span>/);
});
