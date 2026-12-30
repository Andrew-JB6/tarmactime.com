import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AIRCRAFT_FAMILIES } from "./parse-issue.mjs";

const jobsPage = await readFile(new URL("../jobs/index.html", import.meta.url), "utf8");
const jobsJs = await readFile(new URL("../jobs.js", import.meta.url), "utf8");
const home = await readFile(new URL("../index.html", import.meta.url), "utf8");
const citation = await readFile(new URL("../aircraft/citation/index.html", import.meta.url), "utf8");

const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
const board = JSON.parse(await readFile(new URL("../data/jobs.json", import.meta.url), "utf8"));
const lockPattern = /unlock|is-locked|employer-blur|job-lock|jobs-lock|jobs-unlock|data-unlock|Subscribe free to reveal|Reveal employer|once the board is unlocked|<dialog/i;

test("jobs board is fully unlocked: no lock, blur, or signup modal", () => {
  assert.doesNotMatch(jobsPage, lockPattern);
  assert.doesNotMatch(jobsJs, lockPattern);
  assert.doesNotMatch(jobsJs, /localStorage|tt_read_token|TarmacGate|showModal/);
  assert.doesNotMatch(jobsPage, /gate\.js/);
  assert.doesNotMatch(css, /jobs-lock|jobs-unlock|employer-blur|job-lock-banner|employer-hint|is-locked|benefit-grid/);
  assert.doesNotMatch(jobsPage, /Employer Portal/);
  assert.doesNotMatch(jobsPage, /Create Company Account/);
  assert.match(jobsPage, /class="pay-toggle"/);
  assert.match(jobsPage, /id="jobs-filters"/);
  assert.match(jobsPage, /placeholder="Title, employer, ICAO"/);
  assert.match(jobsPage, /<p>No postings match those filters\.<\/p>/);
});

test("jobs board always renders the employer name and a direct Sourced apply link", () => {
  assert.match(jobsJs, /'<p class="job-employer">' \+ escapeHtml\(job\.employer\) \+ "<\/p>"/);
  assert.match(jobsJs, /'<a class="btn btn-gold home-job-apply" href="' \+\s*escapeHtml\(job\.applyUrl\) \+\s*'" target="_blank" rel="noopener noreferrer">Sourced<\/a>'/);
  assert.match(jobsJs, /parts\.push\(job\.employer\)/);
  assert.doesNotMatch(jobsJs, /if \(unlocked\(\)\)|open \?|data-unlock|<button type="button" class="btn btn-gold"/);
  assert.ok(board.jobs.length > 0);
  for (const job of board.jobs) {
    assert.ok(job.employer, job.slug);
    assert.match(job.applyUrl || "", /^https?:\/\//, job.slug);
  }
});

test("the subscriber gate script is gone with the reader", async () => {
  const { access } = await import("node:fs/promises");
  await assert.rejects(access(new URL("../gate.js", import.meta.url)), { code: "ENOENT" });
  assert.doesNotMatch(home, /gate\.js/);
});

test("SEO landing pages stay unblurred", () => {
  assert.doesNotMatch(home, /Subscribe free to reveal employer names/);
  assert.match(citation, /class="job-employer"/);
  assert.doesNotMatch(citation, /Unlock to apply/);
  assert.match(citation, />Sourced</);
});

test("homepage hero drops the duplicate tagline and has no search bar", () => {
  assert.doesNotMatch(home, /class="kicker">Business aviation careers/);
  assert.doesNotMatch(home, /placeholder="Title, employer, ICAO"/);
  assert.doesNotMatch(home, /home-jobs-search|Search jobs/);
  assert.doesNotMatch(home, /hero-lede/);
  assert.match(jobsPage, /placeholder="Title, employer, ICAO"/);
});

test("homepage wires the takeoff video and posters", async () => {
  const { stat } = await import("node:fs/promises");
  const homeJs = await readFile(new URL("../home.js", import.meta.url), "utf8");
  const files = [
    "takeoff-1080p.mp4",
    "takeoff-1080p-poster.webp",
    "takeoff-1080p-poster.jpg",
    "takeoff-1080p-still.webp",
    "takeoff-tall.mp4",
    "takeoff-tall-poster.webp",
    "takeoff-tall-still.webp",
    "takeoff-1080p-frames.bin",
    "takeoff-tall-frames.bin",
  ];
  for (const name of files) {
    const info = await stat(new URL(`../assets/${name}`, import.meta.url));
    assert.ok(info.size > 1000, name);
    assert.ok(home.includes(`/assets/${name}`) || homeJs.includes(`/assets/${name}`), `${name} is used`);
  }
  // Every takeoff file the page asks for is one of the files checked above.
  for (const [, name] of (home + homeJs).matchAll(/\/assets\/(takeoff[^"\s]*)/g)) {
    assert.ok(files.includes(name), name);
  }
  assert.match(home, /class="takeoff-intro"/);
  // Phones only play a clip by itself when it is muted and inline.
  assert.match(home, /<video class="takeoff-video" muted playsinline /);
  assert.match(home, /src="\/assets\/takeoff-1080p-poster\.jpg"/);
  assert.match(home, /id="home-start"/);
  assert.match(home, /src="\/home\.js\?v=\d+"/);
  assert.doesNotMatch(home, /hero-tarmac-loop\.mp4/);
  assert.doesNotMatch(home, /hero-tarmac-poster\.jpg/);
  assert.doesNotMatch(home, /BUSINESS AVIATION CAREERS/);
  // A phone that refuses video (Low Power Mode) still gets a takeoff, from still frames.
  assert.match(homeJs, /playing\.catch\(playRefused\)/);
  assert.match(homeJs, /else if \(introStarted\) playBackup\(\)/);
  for (const [name, seconds] of [["1080p", 3.3], ["tall", 3.5]]) {
    const pack = await readFile(new URL(`../assets/takeoff-${name}-frames.bin`, import.meta.url));
    let count = 0;
    let at = 0;
    for (; at < pack.length; count += 1) {
      assert.equal(pack.toString("latin1", at, at + 4), "RIFF");
      at += pack.readUInt32LE(at + 4) + 8;
    }
    assert.equal(at, pack.length);
    const fps = Number(homeJs.match(/BACKUP_FPS = (\d+)/)[1]);
    assert.ok(Math.abs(count / fps - seconds) < 0.1, `${name} backup has ${count} frames`);
  }
  // The intro must never trap a visitor: a stalled clip or a missing backup moves on to the jobs.
  assert.match(homeJs, /stallTimer = window\.setTimeout\(finishIntro, BACKUP_WAIT_MS\)/);
  assert.match(homeJs, /stallTimer = window\.setTimeout\(finishIntro, STALL_MS\)/);
  assert.match(homeJs, /\.catch\(finishIntro\);/);
  assert.match(homeJs, /if \(!video \|\| video\.error\) \{\s*playBackup\(\);/);
  assert.doesNotMatch(homeJs, /cutout|vortices|empty-runway/);
});

test("takeoff jet holds on frame 1, then autoplays after 2.5s or an early scroll", async () => {
  const homeJs = await (await import("node:fs/promises")).readFile(new URL("../home.js", import.meta.url), "utf8");
  assert.match(homeJs, /HOLD_MS = 2500/);
  assert.match(homeJs, /holdTimer = window\.setTimeout\(startIntroMotion, HOLD_MS\)/);
  assert.match(homeJs, /function startIntroMotion\(/);
  assert.match(homeJs, /function advanceFromUser\(/);
  assert.match(homeJs, /function finishIntro\(/);
  assert.doesNotMatch(homeJs, /tarmac-intro-seen|intro-skipped|scrollTakenOver/);
});

test("desktop gets the 1080p takeoff and upright phones get the lighter tall one", async () => {
  const { readdir, stat } = await import("node:fs/promises");
  const homeJs = await readFile(new URL("../home.js", import.meta.url), "utf8");
  // The stills the clips are built from.
  const frames = (await readdir(new URL("../assets/takeoff-1080p", import.meta.url))).sort();
  assert.equal(frames.length, 62);
  assert.equal(frames[0], "f-001.webp");
  assert.equal(frames[61], "f-062.webp");
  for (const name of frames) {
    const info = await stat(new URL(`../assets/takeoff-1080p/${name}`, import.meta.url));
    assert.ok(info.size > 1000, name);
  }
  const wide = await stat(new URL("../assets/takeoff-1080p.mp4", import.meta.url));
  const tall = await stat(new URL("../assets/takeoff-tall.mp4", import.meta.url));
  assert.ok(tall.size < wide.size, "the phone clip is the lighter one");
  assert.ok(wide.size < 8_000_000, "the desktop clip stays quick to load");
  // Poster preloads are split by orientation, like the clips, so each screen fetches one poster.
  const preloads = home.match(/<link\b[^>]*rel="preload"[^>]*takeoff[^>]*>/g) || [];
  assert.equal(preloads.length, 2);
  assert.match(preloads[0], /takeoff-tall-poster\.webp"[\s\S]*media="[^"]*\(orientation: portrait\)/);
  assert.match(preloads[1], /takeoff-1080p-poster\.webp"[\s\S]*media="[^"]*\(orientation: landscape\)/);
  assert.match(home, /<source media="\(orientation: portrait\)" srcset="\/assets\/takeoff-tall-poster\.webp" type="image\/webp" \/>/);
  assert.match(home, /<source srcset="\/assets\/takeoff-1080p-poster\.webp" type="image\/webp" \/>/);
  assert.match(homeJs, /upright = window\.matchMedia\("\(orientation: portrait\)"\)/);
  assert.match(homeJs, /upright\.matches \? "\/assets\/takeoff-tall\.mp4" : "\/assets\/takeoff-1080p\.mp4"/);
});

test("homepage leads with jobs-first intro, unlocked featured cards, and secondary newsletter", () => {
  const startIdx = home.indexOf('id="home-start"');
  const endIdx = home.indexOf("</main>");
  const homeBody = home.slice(startIdx, endIdx);
  assert.match(homeBody, /Pilot jobs, sourced straight from the operator\./);
  assert.match(homeBody, /href="\/jobs\/"[^>]*>Open positions<\/a>/);
  assert.doesNotMatch(homeBody, /Browse \d+ open roles|Low-time roles \(\d+\)|home-jobs-cta-secondary/);
  assert.doesNotMatch(homeBody, /\/operators\//);
  assert.equal((homeBody.match(/class="job-card home-job-card/g) || []).length, 6);
  assert.doesNotMatch(homeBody, /is-locked|Unlock to apply/);
  assert.doesNotMatch(homeBody, /href="\/(archive|issue|issues|contract-jobs)\//);
  assert.ok(homeBody.indexOf('id="bands"') < homeBody.indexOf('id="about"'));
  assert.ok(homeBody.indexOf('id="about"') < homeBody.indexOf('id="featured-jobs"'));
  assert.ok(homeBody.indexOf('id="featured-jobs"') < homeBody.indexOf('id="join"'));
  assert.ok(homeBody.indexOf('id="about"') < homeBody.indexOf('id="join"'));
  assert.match(homeBody, /Browse by flight time/);
  assert.match(homeBody, /View all pilot jobs/);
  assert.doesNotMatch(homeBody, /View all \d+ pilot jobs|aircraft families|Browse by flight time &amp; aircraft/);
  assert.doesNotMatch(homeBody, /Three steps from search to application|id="how"/);
  assert.match(homeBody, /Browse all roles/);
  assert.doesNotMatch(homeBody, /Browse all \d+ roles/);
  assert.match(homeBody, /<label for="first-name">First name<\/label>/);
  assert.doesNotMatch(homeBody, /Optional<\/span>/);
});

// These run before every daily refresh, so they check the board's code and not which jobs happen to be open.
function boardFunction(name) {
  const source = jobsJs.match(new RegExp(`  function ${name}\\([\\s\\S]*?\\n  }`));
  assert.ok(source, name);
  return new Function(`${source[0]}\nreturn ${name};`)();
}

test("jobs filter sidebar drops Operation and keeps aircraft query values as slugs", () => {
  assert.doesNotMatch(jobsPage, /filter-op|All operations|>Operation</);
  assert.doesNotMatch(jobsJs, /filter-op/);
  assert.match(jobsPage, /id="filter-aircraft"/);
  assert.match(jobsPage, /id="filter-seat"/);
  assert.match(jobsPage, /id="filter-state"/);
  assert.match(jobsJs, /state\.op = p\.get\("op"\) \|\| ""/);
  assert.match(jobsJs, /if \(state\.op && job\.operation !== state\.op\) return false/);
  assert.match(jobsJs, /if \(state\.aircraft\) p\.set\("aircraft", state\.aircraft\)/);
});

test("every aircraft family the parser knows has the same display label on the board", () => {
  for (const { slug, name } of AIRCRAFT_FAMILIES) {
    assert.match(jobsJs, new RegExp(`(?:"${slug}"|\\b${slug}): "${name}"`), slug);
  }
  assert.match(jobsJs, /fillSelect\(\s*"filter-aircraft"[\s\S]*?state\.aircraft,\s*aircraftLabel\s*\)/);
});

test("Seat filter omits Contract Pilot while other seats stay selectable", () => {
  const isSelectableSeat = boardFunction("isSelectableSeat");
  for (const seat of ["Captain", "Chief Pilot", "First Officer", "Instructor"]) {
    assert.equal(isSelectableSeat(seat), true, seat);
  }
  for (const seat of ["Contract", "Contract Pilot", "contract pilot", "", undefined]) {
    assert.equal(isSelectableSeat(seat), false, String(seat));
  }
  assert.match(jobsJs, /filter\(isSelectableSeat\)/);
  const seatSelect = jobsPage.match(/<select id="filter-seat"[\s\S]*?<\/select>/)[0];
  assert.doesNotMatch(seatSelect, /Contract Pilot/);
});

test("State filter is built from open postings and lists only two-letter codes", () => {
  const isSelectableState = boardFunction("isSelectableState");
  for (const code of ["AZ", "TX", "ON"]) assert.equal(isSelectableState(code), true, code);
  for (const value of ["", undefined, "Texas", "tx", "AZ, CA", "Base not listed"]) {
    assert.equal(isSelectableState(value), false, String(value));
  }
  assert.match(jobsJs, /return job\.state;\s*\}\)\.filter\(isSelectableState\)/);
  assert.doesNotMatch(jobsJs, /STATE_NAMES|All locations/);
});
