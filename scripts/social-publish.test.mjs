import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PublishError, checkInstagram, instagramStatus, publishInstagram } from "../social/instagram.mjs";
import { attempt, claimEntry, needsReview, pickJob, postedToday, recordResult, waitForImage } from "../social/publish.mjs";

const quiet = () => {};
const job = {
  id: "captain-citation-xls-jet-linx",
  slug: "captain-citation-xls-jet-linx",
  title: "Captain, Citation XLS",
  employer: "Jet Linx",
  location: "Omaha, NE",
  aircraftFamilies: ["citation"],
  seat: "Captain",
  requirements: ["3,500 TT", "2,000 PIC", "ATP or able to obtain", "1st class medical"],
  certs: [],
  payText: "$145,000–$200,000/year",
  payUnit: "year",
  applyUrl: "https://careers.jetlinx.com/jobs/pic-citation-xls-3/",
  issueDate: "2026-12-22T16:00:00.000Z",
};
const other = (id, extra = {}) => ({ ...job, id, slug: id, ...extra });

const composio = { COMPOSIO_API_KEY: "ck", COMPOSIO_USER_ID: "user" };
const graph = { IG_USER_ID: "178", IG_ACCESS_TOKEN: "token" };

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options, body: options.body ? JSON.parse(options.body) : null });
    const route = routes.find(([match]) => String(url).includes(match));
    if (!route) throw new Error(`unexpected request ${url}`);
    return route[1]();
  };
  return { calls, fetchImpl };
}

test("job picking takes the newest unposted job whose link is open right now", async () => {
  const jobs = [
    other("old", { issueDate: "2026-11-01T00:00:00Z" }),
    other("posted"),
    other("closed"),
    other("unclear"),
    other("aggregator", { applyUrl: "https://flighthired.com/jobs/1" }),
    other("good", { issueDate: "2026-12-20T00:00:00Z" }),
  ];
  const checked = [];
  const check = async ({ id }) => {
    checked.push(id);
    return { closed: "closed", unclear: "unknown" }[id] || "open";
  };
  const picked = await pickJob(jobs, { posts: [{ id: "posted" }] }, { check, log: quiet });
  assert.equal(picked.id, "good");
  assert.ok(!checked.includes("posted") && !checked.includes("aggregator"));
});

test("job picking leaves listings that need rewording for a person", async () => {
  const note = other("note", { requirements: ["No listing, only an application portal"] });
  const contract = other("contract", { title: "Hawker HS-125 Contract Pilot", seat: "Contract" });
  assert.ok(needsReview(note) && needsReview(contract));
  assert.equal(needsReview(job), "");
  const picked = await pickJob([note, contract, job], { posts: [] }, { check: async () => "open", log: quiet });
  assert.equal(picked.id, job.id);
});

test("job picking skips the day when nothing qualifies", async () => {
  const check = async () => "unknown";
  assert.equal(await pickJob([job], { posts: [] }, { check, log: quiet }), null);
  assert.equal(await pickJob([], { posts: [] }, { check, log: quiet }), null);
});

test("Instagram without secrets is skipped, and Composio wins over the Graph API", () => {
  const none = instagramStatus({});
  assert.equal(none.ready, false);
  assert.match(none.reason, /COMPOSIO_API_KEY, COMPOSIO_USER_ID/);
  assert.equal(instagramStatus({ ...composio, COMPOSIO_USER_ID: " " }).ready, false);
  assert.equal(instagramStatus(composio).via, "composio");
  assert.equal(instagramStatus(graph).via, "graph");
  assert.equal(instagramStatus({ ...graph, COMPOSIO_API_KEY: "ck" }).via, "graph");
  assert.equal(instagramStatus({ ...composio, ...graph }).via, "composio");
});

test("a day has one post, whether automated or logged by hand", () => {
  const date = "2026-12-31";
  assert.equal(postedToday({ posts: [{ id: "a", date: "2026-12-30" }] }, date), null);
  assert.equal(postedToday({ posts: [{ id: "a", date }] }, date).id, "a");
  // A pending claim may already be live, so it also counts.
  assert.equal(postedToday({ posts: [claimEntry(job, date)] }, date).id, job.id);
});

test("posted.json keeps the post ID and link, and a failed job is released", async () => {
  const posted = { posts: [{ id: "earlier" }, claimEntry(job, "2026-12-31")] };
  assert.deepEqual(posted.posts[1].results, { instagram: { status: "pending" } });
  const good = await attempt(async () => ({ id: "1", url: "https://www.instagram.com/p/abc/" }), quiet);
  const saved = recordResult(posted, job.id, good).posts[1];
  assert.deepEqual(saved.platforms, ["instagram"]);
  assert.deepEqual(saved.results.instagram, { status: "posted", id: "1", url: "https://www.instagram.com/p/abc/" });

  const failed = await attempt(async () => assert.fail("bad token"), quiet);
  assert.equal(failed.status, "failed");
  assert.deepEqual(recordResult(posted, job.id, failed).posts, [{ id: "earlier" }]);

  const lost = await attempt(async () => {
    throw new PublishError("timed out", { unconfirmed: true });
  }, quiet);
  const kept = recordResult(posted, job.id, lost).posts[1];
  assert.equal(kept.results.instagram.status, "unconfirmed");
  assert.deepEqual(kept.platforms, []);
});

const composioRoutes = (username, publish) => [
  ["INSTAGRAM_GET_USER_INFO", () => reply({ successful: true, error: null, data: { id: "178", username } })],
  ["INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", publish],
  ["INSTAGRAM_POST_IG_USER_MEDIA", () => reply({ successful: true, error: null, data: { id: "c1" } })],
  ["INSTAGRAM_GET_IG_MEDIA", () => reply({ successful: true, error: null, data: { permalink: "https://www.instagram.com/p/abc/" } })],
];
const imageUrl = "https://raw.githubusercontent.com/o/r/sha/card.jpg";

test("Instagram through Composio creates a container and then publishes it", async () => {
  const { calls, fetchImpl } = fakeFetch(
    composioRoutes("tarmac.time", () => reply({ successful: true, error: null, data: { id: "m1" } }))
  );
  const result = await publishInstagram({ env: composio, imageUrl, caption: "Hi #pilotjobs", fetchImpl, log: quiet });
  assert.deepEqual(result, { id: "m1", url: "https://www.instagram.com/p/abc/" });
  assert.deepEqual(calls[1].body, {
    user_id: "user",
    arguments: { ig_user_id: "178", image_url: imageUrl, caption: "Hi #pilotjobs" },
  });
  assert.equal(calls[1].options.headers["x-api-key"], "ck");
  assert.equal(calls[2].body.arguments.creation_id, "c1");
});

test("Composio publishing uses the professional account user_id, not the app-scoped id", async () => {
  const { calls, fetchImpl } = fakeFetch([
    ["INSTAGRAM_GET_USER_INFO", () => reply({ successful: true, error: null, data: { id: "app-scoped", user_id: "178414", username: "tarmac.time" } })],
    ["INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", () => reply({ successful: true, error: null, data: { id: "m1" } })],
    ["INSTAGRAM_POST_IG_USER_MEDIA", () => reply({ successful: true, error: null, data: { id: "c1" } })],
    ["INSTAGRAM_GET_IG_MEDIA", () => reply({ successful: true, error: null, data: { permalink: "https://www.instagram.com/p/abc/" } })],
  ]);
  await publishInstagram({ env: composio, imageUrl, caption: "Hi #pilotjobs", fetchImpl, log: quiet });
  assert.equal(calls[1].body.arguments.ig_user_id, "178414");
  assert.equal(calls[2].body.arguments.ig_user_id, "178414");
});

test("Instagram never posts to another account, and a server error is left unconfirmed", async () => {
  const wrong = fakeFetch(composioRoutes("someone.else", () => assert.fail("published")));
  await assert.rejects(publishInstagram({ env: composio, imageUrl, caption: "x", fetchImpl: wrong.fetchImpl }), /someone\.else/);
  assert.equal(wrong.calls.length, 1);

  const broken = fakeFetch(composioRoutes("tarmac.time", () => reply({}, 502)));
  await assert.rejects(
    publishInstagram({ env: composio, imageUrl, caption: "x", fetchImpl: broken.fetchImpl }),
    (error) => error.unconfirmed === true
  );
  const refused = fakeFetch(composioRoutes("tarmac.time", () => reply({ successful: false, error: "code 9007", data: {} })));
  await assert.rejects(
    publishInstagram({ env: composio, imageUrl, caption: "x", fetchImpl: refused.fetchImpl }),
    (error) => error.unconfirmed === false
  );
});

test("Instagram Graph API waits for the container before publishing", async () => {
  let polls = 0;
  const { calls, fetchImpl } = fakeFetch([
    ["/me?", () => reply({ username: "tarmac.time" })],
    ["/178/media_publish", () => reply({ id: "m2" })],
    ["/178/media", () => reply({ id: "c2" })],
    ["/c2?", () => reply({ status_code: (polls += 1) > 1 ? "FINISHED" : "IN_PROGRESS" })],
    ["/m2?", () => reply({ permalink: "https://www.instagram.com/p/def/" })],
  ]);
  const result = await publishInstagram({ env: graph, imageUrl, caption: "x", fetchImpl, sleep: async () => {}, log: quiet });
  assert.equal(result.id, "m2");
  assert.equal(polls, 2);
  assert.ok(calls.every(({ url }) => url.startsWith("https://graph.instagram.com/")));
  assert.equal((await checkInstagram(graph, { fetchImpl })).id, "178");
});

test("the card must be a public JPEG before Instagram is asked to fetch it", async () => {
  let hits = 0;
  const fetchImpl = async () =>
    (hits += 1) < 3 ? new Response(null, { status: 404 }) : new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
  await waitForImage(imageUrl, { fetchImpl, sleep: async () => {} });
  assert.equal(hits, 3);
  const never = async () => new Response(null, { status: 404 });
  await assert.rejects(waitForImage(imageUrl, { fetchImpl: never, tries: 2, sleep: async () => {} }), /never became public/);
});

test("workflow runs at 11 AM Arizona time and only posts from main", async () => {
  const workflow = await readFile(new URL("../.github/workflows/social-publish.yml", import.meta.url), "utf8");
  assert.match(workflow, /cron: "7 18 \* \* \*"/);
  assert.match(workflow, /dry_run:/);
  assert.match(workflow, /github\.ref != 'refs\/heads\/main'/);
});

test("prepare refuses a second live post on the same Arizona date", async () => {
  const source = await readFile(new URL("../social/publish.mjs", import.meta.url), "utf8");
  assert.match(source, /export function postedToday/);
  assert.match(source, /if \(!dry && today\)/);
  assert.match(source, /Today's job is already handled/);
});
