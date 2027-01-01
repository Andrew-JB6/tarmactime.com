import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import worker, {
  BACKUP_CRON,
  DISPATCH_BODY,
  DISPATCH_CRON,
  DISPATCH_URL,
  arizonaDate,
  dispatchWorkflow,
  handleScheduled,
  inspectToday,
} from "../src/index.js";

const TOKEN = "gh-test-token-not-real";
const NOW = new Date("2027-01-01T19:30:00Z"); // 12:30 PM Arizona on Jan 1

function env(overrides = {}) {
  return { GH_DISPATCH_TOKEN: TOKEN, ...overrides };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options, body: options.body ? JSON.parse(options.body) : null });
    const route = routes.find(([match]) => String(url).includes(match));
    if (!route) throw new Error(`unexpected request ${url}`);
    return route[1](String(url), options);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function liveRun(overrides = {}) {
  return {
    id: 11,
    event: "schedule",
    status: "completed",
    conclusion: "success",
    head_branch: "main",
    created_at: "2027-01-01T18:00:12Z",
    run_started_at: "2027-01-01T18:00:12Z",
    jobs_url: "https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/runs/11/jobs",
    ...overrides,
  };
}

function dryJobs() {
  return {
    jobs: [
      {
        steps: [
          { name: "Pick the job and make the card", conclusion: "success" },
          { name: "Save the dry-run card and caption", conclusion: "success" },
          { name: "Push the card and claim the job", conclusion: "skipped" },
        ],
      },
    ],
  };
}

function liveJobs() {
  return {
    jobs: [
      {
        steps: [
          { name: "Pick the job and make the card", conclusion: "success" },
          { name: "Save the dry-run card and caption", conclusion: "skipped" },
          { name: "Push the card and claim the job", conclusion: "success" },
        ],
      },
    ],
  };
}

test("Arizona calendar date stays on MST with no daylight saving", () => {
  assert.equal(arizonaDate(new Date("2027-01-01T18:00:00Z")), "2027-01-01");
  assert.equal(arizonaDate(new Date("2027-07-01T18:00:00Z")), "2027-07-01");
  assert.equal(arizonaDate(new Date("2027-01-01T06:59:59Z")), "2026-12-31");
});

test("the 11 AM cron dispatches the live workflow on main", async () => {
  const fetchImpl = fakeFetch([["/dispatches", () => new Response(null, { status: 204 })]]);
  const result = await handleScheduled({ cron: DISPATCH_CRON }, env(), fetchImpl, NOW);
  assert.equal(result.status, 204);
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(fetchImpl.calls[0].url, DISPATCH_URL);
  assert.equal(fetchImpl.calls[0].options.method, "POST");
  assert.deepEqual(fetchImpl.calls[0].body, DISPATCH_BODY);
  assert.equal(fetchImpl.calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
  assert.match(fetchImpl.calls[0].options.headers["User-Agent"], /tarmactime-instagram-trigger/);
});

test("a missing token or a non-2xx GitHub response fails the cron", async () => {
  await assert.rejects(dispatchWorkflow({}, async () => new Response(null, { status: 204 })), /GH_DISPATCH_TOKEN/);
  const fetchImpl = fakeFetch([["/dispatches", () => new Response("nope", { status: 403 })]]);
  await assert.rejects(dispatchWorkflow(env(), fetchImpl), /403/);
});

test("the backup skips when a live run already succeeded today", async () => {
  const fetchImpl = fakeFetch([
    ["/actions/workflows/social-publish.yml/runs", () => jsonResponse({ workflow_runs: [liveRun()] })],
    ["/dispatches", () => assert.fail("backup dispatched after a live success")],
  ]);
  const result = await handleScheduled({ cron: BACKUP_CRON }, env(), fetchImpl, NOW);
  assert.deepEqual(result, { skipped: true, reason: "live-success", date: "2027-01-01" });
});

test("the backup ignores a successful dry run and dispatches once", async () => {
  const dry = liveRun({
    id: 22,
    event: "workflow_dispatch",
    jobs_url: "https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/runs/22/jobs",
  });
  const fetchImpl = fakeFetch([
    ["/actions/workflows/social-publish.yml/runs", () => jsonResponse({ workflow_runs: [dry] })],
    ["/actions/runs/22/jobs", () => jsonResponse(dryJobs())],
    ["/dispatches", () => new Response(null, { status: 204 })],
  ]);
  const result = await handleScheduled({ cron: BACKUP_CRON }, env(), fetchImpl, NOW);
  assert.equal(result.status, 204);
  assert.equal(fetchImpl.calls.filter((call) => call.url === DISPATCH_URL).length, 1);
});

test("the backup treats a successful live workflow_dispatch as done", async () => {
  const dispatched = liveRun({
    id: 33,
    event: "workflow_dispatch",
    jobs_url: "https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/runs/33/jobs",
  });
  const fetchImpl = fakeFetch([
    ["/actions/workflows/social-publish.yml/runs", () => jsonResponse({ workflow_runs: [dispatched] })],
    ["/actions/runs/33/jobs", () => jsonResponse(liveJobs())],
    ["/dispatches", () => assert.fail("backup dispatched after a live workflow_dispatch")],
  ]);
  const today = await inspectToday(env(), { fetchImpl, now: NOW });
  assert.equal(today.liveSuccess, true);
  const result = await handleScheduled({ cron: BACKUP_CRON }, env(), fetchImpl, NOW);
  assert.equal(result.skipped, true);
});

test("the backup waits when a run is still in flight, and retries a failed day", async () => {
  const flying = fakeFetch([
    [
      "/actions/workflows/social-publish.yml/runs",
      () => jsonResponse({ workflow_runs: [liveRun({ status: "in_progress", conclusion: null })] }),
    ],
    ["/dispatches", () => assert.fail("backup dispatched while a run was in flight")],
  ]);
  assert.equal((await handleScheduled({ cron: BACKUP_CRON }, env(), flying, NOW)).reason, "run-in-flight");

  const failed = fakeFetch([
    [
      "/actions/workflows/social-publish.yml/runs",
      () => jsonResponse({ workflow_runs: [liveRun({ conclusion: "failure" })] }),
    ],
    ["/dispatches", () => new Response(null, { status: 204 })],
  ]);
  assert.equal((await handleScheduled({ cron: BACKUP_CRON }, env(), failed, NOW)).status, 204);
});

test("yesterday's late GitHub run does not count as today's post", async () => {
  const yesterday = liveRun({
    created_at: "2026-12-31T23:10:25Z",
    run_started_at: "2026-12-31T23:10:25Z",
  });
  const fetchImpl = fakeFetch([
    ["/actions/workflows/social-publish.yml/runs", () => jsonResponse({ workflow_runs: [yesterday] })],
    ["/dispatches", () => new Response(null, { status: 204 })],
  ]);
  const today = await inspectToday(env(), { fetchImpl, now: NOW });
  assert.equal(today.liveSuccess, false);
  assert.equal(today.runCount, 0);
});

test("the public fetch handler does not dispatch", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/"), env());
  assert.equal(response.status, 404);
});

test("wrangler.toml names a separate Worker and keeps the signup Worker untouched", async () => {
  const toml = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /name = "tarmactime-instagram-trigger"/);
  assert.match(toml, /0 18 \* \* \*/);
  assert.match(toml, /30 19 \* \* \*/);
  assert.match(toml, /account_id = "f6483cc9b001be5402cf04cb82b4ed61"/);
  assert.doesNotMatch(toml, /tarmactime-signup/);
});
