import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyEmployerFacts, factsUrl, readAddress, readFacts, readHours, refreshFacts } from "./employer-facts.mjs";
import { generateSite, jobDescription, jobPostingLd } from "./generate-site.mjs";
import { statusKey } from "./job-status.mjs";
import { footerHtml, signupHtml } from "./site-chrome.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFile(path.join(root, rel), "utf8");
const NOW = Date.parse("2026-12-31T00:00:00Z");
const page = (posting) => `<h1>${posting.title}</h1><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", datePosted: "2026-12-01", ...posting })}</script>`;

test("minimum total time is read from the ways employers write it", () => {
  for (const [text, hours] of [
    ["Total Time – 2500 hours", 2500],
    ["Total Flight Time - 3500 hours", 3500],
    ["Total time = 3000 hours, PIC = 1500 hours", 3000],
    ["3,500 hours total fixed-wing time", 3500],
    ["2,500 hours Total Time", 2500],
    ["a minimum of 1500 fixed-wing total time, AND 50 Multi-engine hours", 1500],
    ["Total Time: 500 hours required / 750 hours preferred", 500],
    ["3,000 total time preferred. Total time: 2,500 hours", 2500],
    ["PIC time 1,000 hours. 401(k) after 500 hours of service", undefined],
  ]) assert.equal(readHours(text).minHours, hours, text);
});

test("locations come from the posting, and a page without one adds nothing", () => {
  const nashville = { title: "First Officer", jobLocation: { address: { addressLocality: "Nashville", addressRegion: "TN" } } };
  assert.deepEqual(readFacts(page(nashville)), { location: "Nashville, TN", state: "TN" });
  assert.deepEqual(readFacts(page({ title: "Fractional Phenom SIC - All Airshare Markets" })), { location: "All Airshare Markets", state: "" });
  assert.deepEqual(readFacts(page({ title: "Pilot" })), {});
});

test("a school's one contact address gives its city, and two cities give none", () => {
  const one = "<p>2901 E Spring Street, Suite F<br />Long Beach CA 90806</p>";
  assert.deepEqual(readAddress(one + one), { location: "Long Beach, CA", state: "CA" });
  assert.deepEqual(readAddress(one + "<p>Mesa, AZ 85215</p>"), {});
  assert.deepEqual(readAddress("<p>Call us</p>"), {});
});

test("a job with no hours in the newsletter gets its band from the employer page", async () => {
  const job = { title: "SIC, Gulfstream G-IVSP", employer: "Example", seat: "First Officer", band: "", minHours: null, location: "Anchorage, AK", state: "AK", issueDate: "2026-12-17T00:00:00Z", applyUrl: "https://careers-example.icims.com/jobs/3765/gulfstream-g-ivsp-sic-pilot/job" };
  assert.equal(factsUrl(job.applyUrl), `${job.applyUrl}?in_iframe=1`);
  const body = page({ title: "Gulfstream G-IVSP SIC Pilot", description: "&lt;li&gt;Total Time: 1,500 hours&lt;/li&gt;" });
  const status = await refreshFacts([job], {}, NOW, async (url) => ({ ok: true, status: 200, url, text: async () => body }));
  const [filled] = applyEmployerFacts([job], status);
  assert.equal(filled.band, "middle-time");
  assert.equal(filled.bandLabel, "Middle Time");
  assert.equal(filled.location, "Anchorage, AK");
  // An outage keeps what was read before, and a value from the newsletter is never replaced.
  const later = await refreshFacts([job], status, NOW, async () => { throw new Error("offline"); });
  assert.deepEqual(later, status);
  const own = { ...job, band: "low-time", minHours: 900 };
  assert.equal(applyEmployerFacts([own], status)[0].band, "low-time");
  const closed = await refreshFacts([job], {}, NOW, async (url) => ({ ok: true, status: 200, url, text: async () => body + "<p>This job is no longer available.</p>" }));
  assert.equal(closed[statusKey(job)], undefined);
});

test("a network-wide location is shown but not published as an address", () => {
  const job = { title: "SIC", employer: "Airshare", slug: "sic", location: "All Airshare Markets", state: "", issueDate: "2026-12-01T00:00:00Z" };
  assert.equal(jobPostingLd(job), null);
});

test("an application-only posting points to the employer's page", () => {
  const text = jobDescription({ title: "Flight Instructor", employer: "Aero City Group", requirements: ["No listing, only an application portal"] });
  assert.match(text, /Submit your application on Aero City Group's flight instructor page\./);
  assert.doesNotMatch(text, /No listing/);
});

test("hand-maintained pages carry the shared footer and newsletter form", async () => {
  for (const rel of ["index.html", "jobs/index.html", "404.html"]) assert.ok((await read(rel)).includes(footerHtml()), rel);
  for (const rel of ["index.html", "jobs/index.html"]) {
    const html = await read(rel);
    assert.ok(html.includes(signupHtml()), rel);
    assert.match(html, /src="\/join\.js"/);
  }
  assert.ok(footerHtml().indexOf("footer-links") < footerHtml().indexOf("credit"));
  assert.ok(footerHtml().indexOf("credit") < footerHtml().indexOf("footer-lockup"));
  assert.match(signupHtml(), /Every pilot job, every Tuesday\./);
  assert.match(signupHtml(), />Send me the Tuesday roundup<\/button>/);
  assert.doesNotMatch(signupHtml(), /Optional/);
});

test("generated pages get the form, clickable band cards, and hours under homepage band titles", async () => {
  const site = await mkdtemp(path.join(os.tmpdir(), "tarmactime-"));
  try {
    for (const rel of ["index.html", "jobs/index.html"]) await cp(path.join(root, rel), path.join(site, rel));
    const post = { id: "post_3f5f31c3-e5b5-4055-aa33-3e8bc8cc4ae1", title: "Jobs", slug: "jobs", publish_date: "2026-11-01T00:00:00.000Z" };
    const body = "<p><b>Captain, Learjet 45 — Example Air</b> · Mesa, AZ, 2,500 TT · <a href=\"https://example.com/jobs/12345\">Apply</a></p>";
    await generateSite(site, [post], { [post.id]: body }, Date.parse("2026-12-05T00:00:00Z"));
    const built = (rel) => readFile(path.join(site, rel), "utf8");
    for (const rel of ["index.html", "jobs/index.html", "jobs/captain-learjet-45-example-air/index.html", "time-bands/index.html", "time-bands/low-time/index.html", "time-bands/middle-time/index.html", "time-bands/high-time/index.html"]) {
      const html = await built(rel);
      assert.equal(html.split(signupHtml()).length, 2, rel);
      assert.equal(html.split(footerHtml()).length, 2, rel);
      if (rel.startsWith("jobs/captain")) assert.ok(html.indexOf(">Sourced<") < html.indexOf('id="join"'));
    }
    assert.match(await built("time-bands/high-time/index.html"), /Captain, Learjet 45/);
    assert.equal(((await built("time-bands/index.html")).match(/<a class="panel band-panel" href="\/time-bands\//g) || []).length, 3);
    const home = await built("index.html");
    assert.match(home, /<h3>Low Time<\/h3>\s*<p class="band-hours">200–1,000 hours<\/p>\s*<p>Instruction/);
    assert.doesNotMatch(home, /band-kicker/);
  } finally {
    await rm(site, { recursive: true, force: true });
  }
});
