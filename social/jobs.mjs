// Load the public board, the posted log, and pick the next job to feature.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDirectApplyLink } from "./captions.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const POSTED_FILE = path.join(ROOT, "social", "posted.json");

export async function readJobs(root = ROOT) {
  const board = JSON.parse(await readFile(path.join(root, "data", "jobs.json"), "utf8"));
  return Array.isArray(board.jobs) ? board.jobs : [];
}

export async function readPosted(root = ROOT) {
  try {
    return JSON.parse(await readFile(path.join(root, "social", "posted.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return { posts: [] };
    throw error;
  }
}

export async function writePosted(posted, root = ROOT) {
  const next = {
    posts: [...(posted.posts || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))),
  };
  await writeFile(path.join(root, "social", "posted.json"), JSON.stringify(next, null, 2) + "\n");
}

export function postedIds(posted) {
  return new Set((posted.posts || []).map((entry) => entry.id).filter(Boolean));
}

export function findJob(jobs, id) {
  const needle = String(id || "").trim();
  return jobs.find((job) => job.id === needle || job.slug === needle) || null;
}

export function assertPostable(job) {
  if (!job) throw new Error("No matching job on the public board.");
  if (!job.employer) throw new Error(`Job ${job.id || job.slug} is missing an employer name.`);
  if (!isDirectApplyLink(job.applyUrl)) {
    throw new Error(`Job ${job.id || job.slug} needs a direct employer apply link.`);
  }
  return job;
}

export function unpostedJobs(jobs, posted) {
  const seen = postedIds(posted);
  return jobs
    .map((job, index) => ({ job, index }))
    .filter(({ job }) => !seen.has(job.id) && !seen.has(job.slug))
    .sort((a, b) => {
      const date = Date.parse(b.job.issueDate || 0) - Date.parse(a.job.issueDate || 0);
      return date || a.index - b.index;
    })
    .map(({ job }) => job);
}

export function nextUnpostedJob(jobs, posted) {
  for (const job of unpostedJobs(jobs, posted)) {
    try {
      return assertPostable(job);
    } catch {
      // Skip listings that cannot be posted with a direct employer link.
    }
  }
  return null;
}

export function arizonaDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function logPost(posted, job, { date = arizonaDate(), platforms = ["instagram", "linkedin"] } = {}) {
  const posts = [...(posted.posts || [])];
  if (posts.some((entry) => entry.id === job.id)) return { posts };
  posts.push({
    id: job.id,
    slug: job.slug,
    employer: job.employer,
    title: job.title,
    date,
    platforms,
  });
  return { posts };
}
