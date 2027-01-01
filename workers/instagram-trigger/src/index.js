// Cron Trigger that starts the daily Instagram workflow.
// GitHub's own scheduler has been delaying and skipping social-publish.yml.
// 0 18 * * *  = 11:00 AM America/Phoenix (Arizona has no DST)
// 30 19 * * * = 12:30 PM America/Phoenix, retry only if no live run succeeded today.

export const DISPATCH_CRON = "0 18 * * *";
export const BACKUP_CRON = "30 19 * * *";
export const DISPATCH_URL =
  "https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/workflows/social-publish.yml/dispatches";
export const RUNS_URL =
  "https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/workflows/social-publish.yml/runs";
export const DISPATCH_BODY = { ref: "main", inputs: { dry_run: "false" } };

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "tarmactime-instagram-trigger",
};
const IN_FLIGHT = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);
const DRY_RUN_STEP = "Save the dry-run card and caption";

export function arizonaDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// Arizona is UTC-7 all year, so local midnight is 07:00 UTC on the same calendar date.
export function arizonaDayStartUtc(date) {
  return `${date}T07:00:00Z`;
}

function githubHeaders(token) {
  return { ...GITHUB_HEADERS, Authorization: `Bearer ${token}` };
}

function requireToken(env) {
  const token = typeof env?.GH_DISPATCH_TOKEN === "string" ? env.GH_DISPATCH_TOKEN.trim() : "";
  if (!token) throw new Error("GH_DISPATCH_TOKEN is not set.");
  return token;
}

async function readBody(response) {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

export async function dispatchWorkflow(env, fetchImpl = fetch) {
  const token = requireToken(env);
  const response = await fetchImpl(DISPATCH_URL, {
    method: "POST",
    headers: {
      ...githubHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(DISPATCH_BODY),
  });
  const body = await readBody(response);
  console.log(
    JSON.stringify({
      action: "dispatch",
      status: response.status,
      body: body.slice(0, 500),
    })
  );
  if (response.status < 200 || response.status > 299) {
    throw new Error(`GitHub workflow dispatch failed: ${response.status} ${body.slice(0, 300)}`);
  }
  return { status: response.status, body };
}

async function githubJson(url, token, fetchImpl) {
  const response = await fetchImpl(url, { headers: githubHeaders(token) });
  const body = await readBody(response);
  console.log(JSON.stringify({ action: "github", url, status: response.status }));
  if (response.status < 200 || response.status > 299) {
    throw new Error(`GitHub API ${response.status} for ${url}: ${body.slice(0, 300)}`);
  }
  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new Error(`GitHub API returned non-JSON for ${url}`);
  }
}

function runArizonaDate(run) {
  const stamp = run.run_started_at || run.created_at;
  return stamp ? arizonaDate(new Date(stamp)) : "";
}

async function isDryRun(run, token, fetchImpl) {
  if (run.event === "schedule") return false;
  const jobsUrl =
    run.jobs_url ||
    `https://api.github.com/repos/Andrew-JB6/tarmactime.com/actions/runs/${run.id}/jobs`;
  const payload = await githubJson(jobsUrl, token, fetchImpl);
  const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  return jobs.some((job) =>
    (job.steps || []).some((step) => step.name === DRY_RUN_STEP && step.conclusion === "success")
  );
}

export async function inspectToday(env, { fetchImpl = fetch, now = new Date() } = {}) {
  const token = requireToken(env);
  const date = arizonaDate(now);
  const created = encodeURIComponent(`>=${arizonaDayStartUtc(date)}`);
  const url = `${RUNS_URL}?branch=main&created=${created}&per_page=50`;
  const payload = await githubJson(url, token, fetchImpl);
  const runs = (Array.isArray(payload.workflow_runs) ? payload.workflow_runs : []).filter(
    (run) => run.head_branch === "main" && runArizonaDate(run) === date
  );

  let inFlight = false;
  let liveSuccess = false;
  for (const run of runs) {
    if (IN_FLIGHT.has(run.status)) {
      inFlight = true;
      continue;
    }
    if (run.status !== "completed" || run.conclusion !== "success") continue;
    if (await isDryRun(run, token, fetchImpl)) continue;
    liveSuccess = true;
  }
  return { date, inFlight, liveSuccess, runCount: runs.length };
}

export async function handleScheduled(controller, env, fetchImpl = fetch, now = new Date()) {
  const cron = controller?.cron || DISPATCH_CRON;
  console.log(JSON.stringify({ action: "scheduled", cron, arizonaDate: arizonaDate(now) }));

  if (cron === BACKUP_CRON) {
    const today = await inspectToday(env, { fetchImpl, now });
    if (today.inFlight) {
      console.log(JSON.stringify({ action: "backup-skip", reason: "run-in-flight", date: today.date }));
      return { skipped: true, reason: "run-in-flight", date: today.date };
    }
    if (today.liveSuccess) {
      console.log(JSON.stringify({ action: "backup-skip", reason: "live-success", date: today.date }));
      return { skipped: true, reason: "live-success", date: today.date };
    }
    console.log(JSON.stringify({ action: "backup-dispatch", date: today.date, runs: today.runCount }));
  }

  return dispatchWorkflow(env, fetchImpl);
}

export default {
  async scheduled(controller, env) {
    await handleScheduled(controller, env, fetch);
  },
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
