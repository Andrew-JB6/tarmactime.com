#!/usr/bin/env node
// Build one Instagram/LinkedIn job post from data/jobs.json.
// Never publishes. Writes social/out/<date>-<slug>.png plus captions.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkJob } from "../scripts/job-status.mjs";
import { cardModel, photoForJob } from "./card.mjs";
import { instagramCaption, linkedinCaption } from "./captions.mjs";
import {
  ROOT,
  arizonaDate,
  assertPostable,
  findJob,
  logPost,
  nextUnpostedJob,
  readJobs,
  readPosted,
  writePosted,
} from "./jobs.mjs";
import { photoExists, renderCard } from "./render.mjs";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function usage() {
  return `Usage:
  node social/make-post.mjs                     Pick the next unposted open job, newest first
  node social/make-post.mjs --id <job-id>       Render one job by id or slug
  node social/make-post.mjs --list              Show the next unposted jobs
  node social/make-post.mjs --log --id <job-id> Record a job as posted after Andrew publishes it
  node social/make-post.mjs --skip-check        Skip the live apply-link check (tests only)

Never posts to Instagram or LinkedIn.`;
}

async function verifyOpen(job, skipCheck) {
  if (skipCheck) return "skipped";
  const result = await checkJob(job);
  if (result === "closed") {
    throw new Error(`Apply link looks closed for ${job.id}: ${job.applyUrl}`);
  }
  if (result === "unknown") {
    console.warn(`Apply link could not be confirmed automatically for ${job.id}. Open ${job.applyUrl} and confirm the posting is still listed before publishing.`);
  }
  return result;
}

async function writePost(job, { date, outDir, skipCheck }) {
  assertPostable(job);
  const status = await verifyOpen(job, skipCheck);
  const photo = photoForJob(job, photoExists);
  const model = cardModel(job, photo);
  const slug = job.slug || job.id;
  const base = `${date}-${slug}`;
  await mkdir(outDir, { recursive: true });
  const png = path.join(outDir, `${base}.png`);
  const instagram = path.join(outDir, `${base}-instagram.txt`);
  const linkedin = path.join(outDir, `${base}-linkedin.md`);
  await renderCard(model, png);
  await writeFile(instagram, instagramCaption(job));
  await writeFile(linkedin, linkedinCaption(job));
  return { job, status, photo, png, instagram, linkedin, model };
}

async function main() {
  if (hasFlag("--help") || hasFlag("-h")) {
    console.log(usage());
    return;
  }

  const jobs = await readJobs();
  const posted = await readPosted();
  const date = arg("--date") || arizonaDate();
  const outDir = arg("--out") || path.join(ROOT, "social", "out");
  const skipCheck = hasFlag("--skip-check");

  if (hasFlag("--list")) {
    const next = nextUnpostedJob(jobs, posted);
    console.log(next ? `${next.id}\t${next.employer}\t${next.title}` : "No unposted jobs with a direct apply link.");
    return;
  }

  if (hasFlag("--log")) {
    const job = assertPostable(findJob(jobs, arg("--id")));
    const next = logPost(posted, job, { date });
    await writePosted(next);
    console.log(`Logged ${job.id} as posted on ${date}.`);
    return;
  }

  const id = arg("--id");
  const job = id ? findJob(jobs, id) : nextUnpostedJob(jobs, posted);
  if (!job) throw new Error(id ? `No job matches ${id}.` : "No unposted job with a direct apply link.");
  assertPostable(job);

  if (!id && posted.posts?.some((entry) => entry.id === job.id)) {
    throw new Error(`${job.id} is already in social/posted.json.`);
  }

  const result = await writePost(job, { date, outDir, skipCheck });
  console.log(`Job: ${result.job.id}`);
  console.log(`Link check: ${result.status}`);
  console.log(`Photo: ${result.photo}`);
  console.log(`Card: ${result.png}`);
  console.log(`Instagram: ${result.instagram}`);
  console.log(`LinkedIn: ${result.linkedin}`);
  console.log("Show Andrew the card and captions for review. Do not post. Log with --log only after he publishes.");
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
