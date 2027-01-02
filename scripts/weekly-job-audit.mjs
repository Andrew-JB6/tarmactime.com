#!/usr/bin/env node
// Compares the Sunday browser audit with the daily checker. Verified-closed jobs the checker
// called open are given the second strike so the rebuild takes them down. UNKNOWN never removes.
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { statusKey } from "./job-status.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const auditDir = path.join(root, "audit");
const files = (await readdir(auditDir)).filter((name) => /^closed-jobs-audit-\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();
if (!files.length) throw new Error("No browser audit file found");
const audit = JSON.parse(await readFile(path.join(auditDir, files.at(-1)), "utf8"));
const jobs = JSON.parse(await readFile(path.join(root, "data", "jobs.json"), "utf8")).jobs;
const status = JSON.parse(await readFile(path.join(root, "data", "job-status.json"), "utf8"));

const falseOpens = [];
const rows = [];
for (const job of jobs) {
  const seen = audit.jobs[job.slug] || {};
  const checker = status[statusKey(job)]?.result || "unknown";
  rows.push({ slug: job.slug, employer: job.employer, title: job.title, host: seen.host || "", audit: seen.verdict, checker });
  if (seen.verdict === "closed" && checker === "open") {
    falseOpens.push({ job, seen, checker });
    const key = statusKey(job);
    const previous = status[key] || {};
    status[key] = {
      ...previous,
      checked: new Date().toISOString(),
      result: "closed",
      strikes: Math.max(2, previous.strikes || 0),
      lastStrike: new Date().toISOString(),
    };
  }
}

await writeFile(path.join(root, "data", "job-status.json"), JSON.stringify(status, null, 2) + "\n");

const byHost = {};
for (const row of rows) {
  const host = row.host || "unknown";
  byHost[host] ||= { total: 0, open: 0, closed: 0, unknown: 0, falseOpens: 0 };
  byHost[host].total += 1;
  byHost[host][row.audit || "unknown"] += 1;
  if (row.audit === "closed" && row.checker === "open") byHost[host].falseOpens += 1;
}

const lines = [
  "The Sunday browser audit found listings the daily checker still called open.",
  "",
  "## False opens",
  "",
];
if (!falseOpens.length) lines.push("None. No pull request is needed.");
for (const item of falseOpens) {
  lines.push(`- ${item.job.employer} — ${item.job.title} (${item.seen.host || item.job.applyUrl})`);
}
lines.push("", "## Hosts the checker got wrong", "");
for (const [host, counts] of Object.entries(byHost).filter(([, counts]) => counts.falseOpens)) {
  lines.push(`- ${host}: ${counts.falseOpens} false open${counts.falseOpens === 1 ? "" : "s"}`);
}
await writeFile(path.join(auditDir, "weekly-audit-pr.md"), lines.join("\n") + "\n");
await writeFile(path.join(auditDir, "weekly-audit-summary.json"), JSON.stringify({ byHost, falseOpens: falseOpens.map((item) => item.job.slug) }, null, 2) + "\n");

if (falseOpens.length) {
  const { spawnSync } = await import("node:child_process");
  const rebuilt = spawnSync("node", ["scripts/build-public-pages.mjs"], {
    cwd: root,
    env: { ...process.env, ISSUE_DELAY_DAYS: "0" },
    stdio: "inherit",
  });
  if (rebuilt.status) process.exit(rebuilt.status);
}

if (process.env.GITHUB_OUTPUT) {
  await writeFile(process.env.GITHUB_OUTPUT, `changed=${falseOpens.length ? "true" : "false"}\n`, { flag: "a" });
}
console.log(`false opens: ${falseOpens.length}`);
