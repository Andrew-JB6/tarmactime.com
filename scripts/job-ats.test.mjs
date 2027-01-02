import assert from "node:assert/strict";
import test from "node:test";
import { checkAts, detectionMethod } from "./job-ats.mjs";
import { checkJob, isListed, nextEntry } from "./job-status.mjs";

const NOW = Date.parse("2027-01-02T12:00:00.000Z");

const answer = (body, status = 200, url = "https://example.com") => ({
  ok: status >= 200 && status < 300,
  status,
  url,
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  json: async () => (typeof body === "string" ? JSON.parse(body) : body),
});

test("each ATS names the detection method the daily checker uses", () => {
  assert.equal(detectionMethod("https://acme.wd1.myworkdayjobs.com/en-US/Careers/job/X/Pilot_R1"), "workday-cxs");
  assert.equal(detectionMethod("https://job-boards.greenhouse.io/acme/jobs/1234567"), "greenhouse-api");
  assert.equal(detectionMethod("https://jobs.lever.co/acme/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"), "lever-api");
  assert.equal(detectionMethod("https://recruiting.paylocity.com/Recruiting/Jobs/Details/1234567"), "paylocity-page");
  assert.equal(detectionMethod("https://www.paycomonline.net/v4/ats/web.php/portal/ABC/jobs/12345"), "paycom-api");
});

test("Greenhouse, Lever, Workday, and BambooHR closed APIs take a posting down", async () => {
  const greenhouse = await checkAts(
    { title: "Pilot", applyUrl: "https://job-boards.greenhouse.io/acme/jobs/99" },
    async () => answer({ status: 404, error: "Job not found" }, 404)
  );
  assert.equal(greenhouse.result, "closed");
  assert.equal(greenhouse.reliable, true);

  const lever = await checkAts(
    { title: "First Officer", applyUrl: "https://jobs.lever.co/acme/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" },
    async () => answer({ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", text: "First Officer" })
  );
  assert.equal(lever.result, "open");

  const workday = await checkAts(
    { title: "Captain", applyUrl: "https://acme.wd1.myworkdayjobs.com/en-US/Careers/job/DAL/Captain_R1" },
    async (url) => {
      assert.match(String(url), /\/wday\/cxs\/acme\/Careers\/job\/DAL\/Captain_R1/);
      return answer("", 404);
    }
  );
  assert.equal(workday.result, "closed");

  const bamboo = await checkAts(
    { title: "Captain", applyUrl: "https://acme.bamboohr.com/careers/12" },
    async () => answer({ result: { jobOpening: { jobOpeningName: "Captain", jobOpeningStatus: "Closed" } } })
  );
  assert.equal(bamboo.result, "closed");
});

test("a Workgr8 posting is open from its JobPosting data and closed when the page is gone", async () => {
  const open = await checkAts(
    { title: "Helicopter Air Ambulance Pilot", applyUrl: "https://metroaviation.workgr8.com/jobs/536/helicopter-air-ambulance-pilot" },
    async () => answer('<script type="application/ld+json">{"@type":"JobPosting","title":"Helicopter Air Ambulance Pilot"}</script>')
  );
  assert.equal(open.result, "open");
  const closed = await checkAts(
    { title: "Helicopter Air Ambulance Pilot", applyUrl: "https://metroaviation.workgr8.com/jobs/1/gone" },
    async () => answer("missing", 404)
  );
  assert.equal(closed.result, "closed");
});

test("Paylocity JobNotFound and SuccessFactors filled pages are closed", async () => {
  const paylocity = await checkAts(
    { title: "Captain", applyUrl: "https://recruiting.paylocity.com/Recruiting/Jobs/Details/1234567" },
    async () => answer("<html>gone</html>", 200, "https://recruiting.paylocity.com/Recruiting/Jobs/JobNotFound")
  );
  assert.equal(paylocity.result, "closed");

  const filled = await checkJob(
    {
      title: "Captain, Gulfstream G650ER",
      applyUrl: "https://jobs.jetaviation.com/job/Addison-Captain-Gulfstream-650ER/1376117157/",
    },
    async () => answer("<h1>Captain, Gulfstream G650ER</h1><p>Sorry, this position has been filled.</p>")
  );
  assert.equal(filled, "closed");
});

test("UNKNOWN is not reliable, and a one-off stays listed for 14 days", () => {
  const job = { issueDate: new Date(NOW - 2 * 86_400_000).toISOString() };
  const unknown = nextEntry(undefined, "unknown", NOW, { reliable: false });
  assert.equal(unknown.lastVerifiedOpen, undefined);
  assert.ok(isListed(job, unknown, NOW));
  assert.ok(isListed({ issueDate: new Date(NOW - 20 * 86_400_000).toISOString() }, unknown, NOW, { checkedThisRun: true }) === false);
  assert.ok(isListed({ issueDate: new Date(NOW - 20 * 86_400_000).toISOString() }, unknown, NOW), "UNKNOWN never removes a job when the checker did not run");
  const verified = nextEntry(undefined, "open", NOW, { reliable: true });
  assert.equal(verified.lastVerifiedOpen, verified.checked);
  const stale = nextEntry(verified, "unknown", NOW + 15 * 86_400_000, { reliable: false });
  assert.ok(!isListed(job, stale, NOW + 15 * 86_400_000, { checkedThisRun: true }));
});
