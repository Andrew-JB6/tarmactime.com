import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { X_CLOSING_LINE, X_LIMIT, looksLikeLink, xCaption, xLength } from "../social/captions.mjs";
import { checkInstagram, oauthHeader, platformStatus, publishInstagram, publishX, xIncludesUrl } from "../social/platforms.mjs";
import { claimEntry, needsReview, pickJob, planDay, publishAll, recordResults, waitForImage } from "../social/publish.mjs";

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
const x = { X_API_KEY: "k", X_API_SECRET: "ks", X_ACCESS_TOKEN: "t", X_ACCESS_SECRET: "ts" };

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

test("X caption ends with the bio line, has no link, and uses 2 or 3 hashtags", () => {
  const caption = xCaption(job);
  assert.ok(caption.endsWith(`\n${X_CLOSING_LINE}`));
  assert.equal(X_CLOSING_LINE, "Apply via the link in our bio.");
  assert.equal(looksLikeLink(caption), false);
  assert.match(caption, /Citation XLS Captain at Jet Linx/);
  assert.match(caption, /\$145,000–\$200,000\/year/);
  assert.match(xCaption({ ...job, title: "Challenger 300 SIC" }), /^✈️ Challenger 300 SIC at Jet Linx\n/);
  const tags = caption.match(/#\w+/g);
  assert.ok(tags.length >= 2 && tags.length <= 3);
});

test("X caption with a link uses the employer's own address", () => {
  const caption = xCaption(job, { includeUrl: true });
  assert.ok(caption.endsWith(`Apply: ${job.applyUrl}`));
  assert.doesNotMatch(caption, /link in our bio/);
  assert.throws(() => xCaption({ ...job, applyUrl: "https://flyhire.com/x" }, { includeUrl: true }), /employer/);
  assert.equal(xIncludesUrl({}), false);
  assert.equal(xIncludesUrl({ X_INCLUDE_URL: "false" }), false);
  assert.equal(xIncludesUrl({ X_INCLUDE_URL: "true" }), true);
});

test("X caption leaves out undisclosed pay and drops whole facts to fit 280", () => {
  assert.doesNotMatch(xCaption({ ...job, payText: "" }), /\$/);
  assert.doesNotMatch(xCaption({ ...job, payText: "$10,000 bonus", payUnit: "bonus" }), /\$/);
  const long = "ATP certificate with ".concat("many ratings and ".repeat(15), "a medical");
  const caption = xCaption({ ...job, requirements: ["3,500 TT", long] });
  assert.ok(xLength(caption) <= X_LIMIT);
  assert.match(caption, /3,500 TT/);
  assert.doesNotMatch(caption, /many ratings/);
  const linked = xCaption({ ...job, requirements: ["3,500 TT", "ATP, see jetlinx.com"] });
  assert.equal(looksLikeLink(linked), false);
});

test("X length counts links as 23 and emoji as 2", () => {
  assert.equal(xLength("abc–"), 4);
  assert.equal(xLength("🛩"), 2);
  assert.equal(xLength(`a ${job.applyUrl}`), 25);
});

test("platforms without secrets are skipped, and Composio wins over the Graph API", () => {
  const none = platformStatus({});
  assert.equal(none.instagram.ready, false);
  assert.match(none.instagram.reason, /COMPOSIO_API_KEY, COMPOSIO_USER_ID/);
  assert.match(none.x.reason, /X_API_KEY/);
  assert.equal(platformStatus({ ...x, X_ACCESS_SECRET: " " }).x.ready, false);
  assert.equal(platformStatus(composio).instagram.via, "composio");
  assert.equal(platformStatus(graph).instagram.via, "graph");
  assert.equal(platformStatus({ ...graph, COMPOSIO_API_KEY: "ck" }).instagram.via, "graph");
  assert.equal(platformStatus({ ...composio, ...graph }).instagram.via, "composio");
});

test("one platform failing or missing its secrets does not stop the other", async () => {
  const lines = [];
  const log = (line) => lines.push(line);
  const publishers = {
    instagram: async () => {
      throw new Error("bad token");
    },
    x: async () => ({ id: "9", url: "https://x.com/TarmacTime/status/9" }),
  };
  const both = await publishAll({ platforms: ["instagram", "x"], status: platformStatus({ ...composio, ...x }), publishers, log });
  assert.equal(both.instagram.status, "failed");
  assert.deepEqual(both.x, { status: "posted", id: "9", url: "https://x.com/TarmacTime/status/9" });

  const only = await publishAll({ platforms: ["x"], status: platformStatus(x), publishers, log });
  assert.deepEqual(Object.keys(only), ["x"]);
  assert.ok(lines.some((line) => /Skipping instagram: missing COMPOSIO_API_KEY/.test(line)));
});

test("a day has one job, and a second run only fills in what did not post", () => {
  const date = "2026-12-31";
  const ready = ["instagram", "x"];
  const entry = (instagram, xStatus) => ({
    posts: [{ id: "a", date, results: { instagram: { status: instagram }, x: { status: xStatus } } }],
  });
  assert.equal(planDay({ posts: [] }, date, ready).action, "new");
  assert.equal(planDay(entry("posted", "posted"), date, ready).action, "done");
  assert.deepEqual(planDay(entry("posted", "failed"), date, ready).platforms, ["x"]);
  assert.deepEqual(planDay(entry("posted", "skipped"), date, ready).platforms, ["x"]);
  assert.equal(planDay(entry("posted", "skipped"), date, ["instagram"]).action, "done");
  // These may already be live, so they are never sent again.
  assert.equal(planDay(entry("unconfirmed", "pending"), date, ready).action, "done");
  // Logged by hand after Andrew posted.
  assert.equal(planDay({ posts: [{ id: "a", date }] }, date, ready).action, "done");
});

test("posted.json keeps post IDs, and a job that went nowhere is released", () => {
  const posted = { posts: [{ id: "earlier" }, claimEntry(job, "2026-12-31", platformStatus(composio))] };
  assert.deepEqual(posted.posts[1].results, { instagram: { status: "pending" }, x: { status: "skipped" } });
  const good = { status: "posted", id: "1", url: "https://www.instagram.com/p/abc/" };
  const saved = recordResults(posted, job.id, { instagram: good }).posts[1];
  assert.deepEqual(saved.platforms, ["instagram"]);
  assert.deepEqual(saved.results.instagram, good);
  assert.deepEqual(recordResults(posted, job.id, { instagram: { status: "failed" } }).posts, [{ id: "earlier" }]);
  assert.equal(recordResults(posted, job.id, { instagram: { status: "unconfirmed" } }).posts.length, 2);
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

test("X uploads the card and attaches it to the post", async () => {
  const { calls, fetchImpl } = fakeFetch([
    ["/2/media/upload", () => reply({ data: { id: "55" } })],
    ["/2/tweets", () => reply({ data: { id: "99" } }, 201)],
  ]);
  const result = await publishX({ env: x, image: Buffer.from("jpg"), caption: "Hello", fetchImpl });
  assert.deepEqual(calls[0].body, { media: "anBn", media_category: "tweet_image" });
  assert.deepEqual(calls[1].body, { text: "Hello", media: { media_ids: ["55"] } });
  assert.match(calls[1].options.headers.Authorization, /^OAuth oauth_consumer_key="k"/);
  assert.deepEqual(result, { id: "99", url: "https://x.com/TarmacTime/status/99" });
});

test("OAuth 1.0a signature matches the RFC 5849 HMAC-SHA1 steps", () => {
  // Expected value computed separately with openssl.
  const header = oauthHeader({ method: "POST", url: "https://api.x.com/2/tweets", env: x }, { nonce: "abc", timestamp: 1700000000 });
  assert.match(header, /oauth_signature="FI23v5rOuuDUogPktMVhC7WaayA%3D"/);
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
  assert.match(workflow, /cron: "0 18 \* \* \*"/);
  assert.match(workflow, /dry_run:/);
  assert.match(workflow, /github\.ref != 'refs\/heads\/main'/);
});
