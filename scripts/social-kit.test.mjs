import assert from "node:assert/strict";
import test from "node:test";
import { cardHtml, cardModel, detailLines, formatPay, payDisclosed } from "../social/card.mjs";
import { instagramCaption, isDirectApplyLink, linkedinCaption } from "../social/captions.mjs";
import { assertPostable, nextUnpostedJob, unpostedJobs } from "../social/jobs.mjs";

const jetLinx = {
  id: "captain-citation-xls-jet-linx",
  slug: "captain-citation-xls-jet-linx",
  title: "Captain, Citation XLS",
  employer: "Jet Linx",
  location: "Omaha, NE",
  state: "NE",
  aircraftFamilies: ["citation"],
  aircraftModel: "Citation",
  seat: "Captain",
  hoursText: "3,500 TT",
  requirements: [
    "3,500 TT",
    "2,000 PIC",
    "ATP or able to obtain",
    "1st class medical",
    "Live within a two-hour call-out or willing to relocate",
  ],
  certs: ["ATP or able to obtain", "1st class medical"],
  payText: "$145,000–$200,000/year",
  payUnit: "year",
  applyUrl: "https://careers.jetlinx.com/jobs/pic-citation-xls-3/",
  issueDate: "2026-12-22T16:00:00.000Z",
};

const unpaid = {
  ...jetLinx,
  id: "pilot-in-command-hondajet-ha420-cutter-aviation",
  slug: "pilot-in-command-hondajet-ha420-cutter-aviation",
  title: "Pilot in Command, HondaJet HA420",
  employer: "Cutter Aviation",
  location: "Phoenix, AZ (PHX)",
  aircraftFamilies: ["hondajet"],
  payText: "",
  payUnit: "",
  applyUrl: "https://recruiting.paylocity.com/recruiting/jobs/Details/4719871",
};

test("generator rejects jobs without a direct employer apply link", () => {
  assert.equal(isDirectApplyLink(""), false);
  assert.equal(isDirectApplyLink("careers.jetlinx.com/jobs/pic-citation-xls-3/"), false);
  assert.equal(isDirectApplyLink("https://www.flighthired.com/jobs/12345"), false);
  assert.equal(isDirectApplyLink("https://flyhire.com/job/abc"), false);
  assert.equal(isDirectApplyLink("https://bestpilotjobs.com/opening/1"), false);
  assert.equal(isDirectApplyLink("https://aeroscout.com/jobs/pilot"), false);
  assert.equal(isDirectApplyLink(jetLinx.applyUrl), true);

  assert.throws(() => assertPostable({ ...jetLinx, applyUrl: "" }), /direct employer apply link/);
  assert.throws(
    () => assertPostable({ ...jetLinx, applyUrl: "https://flighthired.com/jobs/citation-xls" }),
    /direct employer apply link/
  );
  assert.throws(() => instagramCaption({ ...jetLinx, applyUrl: "https://flyhire.com/x" }), /employer/);
  assert.throws(() => linkedinCaption({ ...jetLinx, applyUrl: "" }), /employer/);
});

test("card omits the pay line when pay isn't disclosed", () => {
  assert.equal(payDisclosed(unpaid), false);
  assert.equal(formatPay(unpaid), "");
  const html = cardHtml(cardModel(unpaid, "hondajet.jpg"));
  assert.doesNotMatch(html, /class="pay"/);
  assert.doesNotMatch(html, /\$145,000/);
  assert.match(html, /Cutter Aviation · Phoenix, AZ/);
});

test("card keeps the gold pay line when pay is disclosed", () => {
  assert.equal(formatPay(jetLinx), "$145,000–$200,000");
  const html = cardHtml(cardModel(jetLinx, "citation.jpg"));
  assert.match(html, /class="pay">\$145,000–\$200,000</);
  assert.match(html, /Jet Linx · Omaha, NE/);
  assert.match(html, /Citation XLS<br\/>Captain/);
  assert.match(html, /3,500 TT · 2,000 PIC/);
  assert.match(html, /ATP or able to obtain · 1st class medical/);
  assert.match(html, /TARMACTIME|tarmactime\.com/);
  assert.doesNotMatch(html, /SOURCED|Sourced/);
});

test("bonus-only pay is treated as undisclosed", () => {
  const bonus = { ...jetLinx, payText: "$10,000 bonus", payUnit: "bonus" };
  assert.equal(payDisclosed(bonus), false);
  assert.doesNotMatch(cardHtml(cardModel(bonus, "citation.jpg")), /class="pay"/);
});

test("captions use the employer apply link and the required closing lines", () => {
  const ig = instagramCaption(jetLinx);
  assert.match(ig, /Apply: careers\.jetlinx\.com\/jobs\/pic-citation-xls-3\//);
  assert.doesNotMatch(ig, /flighthired|flyhire|bestpilotjobs|aeroscout/i);
  assert.match(ig, /Save this, and tag a pilot who should see it\.\n\nWe only repost publicly listed openings/);
  assert.match(ig, /#tarmactime\n$/);

  const li = linkedinCaption(jetLinx);
  assert.match(li, /Apply: https:\/\/careers\.jetlinx\.com\/jobs\/pic-citation-xls-3\//);
  assert.match(li, /https:\/\/tarmactime\.com/);
});

test("next unposted job skips the posted log and stays newest first", () => {
  const older = { ...unpaid, id: "older-job", slug: "older-job", issueDate: "2026-12-01T00:00:00.000Z" };
  const posted = { posts: [{ id: jetLinx.id }] };
  const next = nextUnpostedJob([jetLinx, unpaid, older], posted);
  assert.equal(next.id, unpaid.id);
  assert.deepEqual(
    unpostedJobs([jetLinx, unpaid, older], posted).map((job) => job.id),
    [unpaid.id, older.id]
  );
});

test("detail lines stay within two rows", () => {
  assert.ok(detailLines(jetLinx).length <= 2);
  assert.ok(detailLines(unpaid).length <= 2);
});

test("multi-base locations collapse to ICAO codes on the card", () => {
  const boutique = {
    ...unpaid,
    employer: "Boutique Air",
    location: "Boston (BOS), Dallas–Fort Worth (DFW), or Portland (PDX)",
    title: "First Officer, PC-12",
    aircraftFamilies: ["pc-12"],
    payText: "$33.33/hour",
    payUnit: "hour",
  };
  const html = cardHtml(cardModel(boutique, "pc-12.jpg"));
  assert.match(html, /Boutique Air · BOS · DFW · PDX/);
  assert.match(html, /class="pay">\$33.33\/hour</);
});
