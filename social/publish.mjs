#!/usr/bin/env node
// Daily Instagram auto-publishing, run by .github/workflows/social-publish.yml.
//   prepare [--dry-run]                    Pick a job, render the card, claim it in posted.json
//   publish --id <job-id> --image-url <u>  Post the claimed job and record the result
// See social/PUBLISHING.md.

import { spawnSync } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkJob } from "../scripts/job-status.mjs";
import { cardModel, photoForJob } from "./card.mjs";
import { instagramCaption } from "./captions.mjs";
import { ROOT, arizonaDate, assertPostable, findJob, readJobs, readPosted, unpostedJobs, writePosted } from "./jobs.mjs";
import { checkInstagram, instagramStatus, publishInstagram } from "./instagram.mjs";
import { photoExists, renderCard } from "./render.mjs";

export const PUBLISHED_DIR = path.join("social", "published");
const INSTAGRAM_CAPTION_LIMIT = 2200;
const CHECK_BATCH = 5;

export function captionFor(job) {
  const caption = instagramCaption(job);
  if (caption.length > INSTAGRAM_CAPTION_LIMIT) throw new Error("Instagram caption is too long.");
  return caption;
}

// Listings that read badly without a person rewording them. They stay available to the skill.
export function needsReview(job) {
  const text = [job.title, job.hoursText, ...(job.requirements || []), ...(job.certs || [])].join(" ");
  if (/\bno listing\b|application portal|direct from (?:the )?listing/i.test(text)) return "has an editor's note in its details";
  if (/^contract$/i.test(job.seat || "")) return "is a contract listing with no seat named";
  return "";
}

// Newest first, like the skill. Nobody is there to open an unclear page, so only
// a link confirmed "open" right now qualifies. "unknown" and "closed" are passed over.
export async function pickJob(jobs, posted, { check = checkJob, log = console.log } = {}) {
  const candidates = unpostedJobs(jobs, posted).filter((job) => {
    try {
      assertPostable(job);
      captionFor(job);
      const reason = needsReview(job);
      if (reason) throw new Error(`${reason}; post it by hand if you want it.`);
      return true;
    } catch (error) {
      log(`Passing over ${job.id}: ${error.message}`);
      return false;
    }
  });
  for (let start = 0; start < candidates.length; start += CHECK_BATCH) {
    const batch = candidates.slice(start, start + CHECK_BATCH);
    const results = await Promise.all(batch.map((job) => check(job)));
    for (const [index, job] of batch.entries()) {
      if (results[index] === "open") return job;
      log(`Passing over ${job.id}: apply link is ${results[index]}.`);
    }
  }
  return null;
}

// One job a day. A post that definitely failed is taken back out of the log, so it can be tried again.
export function postedToday(posted, date) {
  return (posted.posts || []).find((post) => post.date === date) || null;
}

export function claimEntry(job, date) {
  return {
    id: job.id,
    slug: job.slug,
    employer: job.employer,
    title: job.title,
    date,
    platforms: [],
    card: `${PUBLISHED_DIR}/${date}-${job.slug || job.id}.png`,
    results: { instagram: { status: "pending" } },
  };
}

export function recordResult(posted, id, result) {
  const posts = (posted.posts || []).filter((entry) => entry.id !== id || result.status !== "failed");
  return {
    posts: posts.map((entry) =>
      entry.id === id
        ? { ...entry, platforms: result.status === "posted" ? ["instagram"] : [], results: { instagram: result } }
        : entry
    ),
  };
}

// Turns the outcome into a record instead of throwing, so it always reaches posted.json.
export async function attempt(publisher, log = console.log) {
  try {
    const { id, url } = await publisher();
    log(`Posted to Instagram: ${url || id}`);
    return { status: "posted", id, url };
  } catch (error) {
    const status = error.unconfirmed ? "unconfirmed" : "failed";
    const message = String(error.message).slice(0, 300);
    log(`::error::Instagram ${status}: ${message.replace(/\s+/g, " ")}`);
    return { status, error: message };
  }
}

export async function waitForImage(url, { fetchImpl = fetch, tries = 30, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let count = 0; count < tries; count += 1) {
    if (count) await sleep(5000);
    try {
      const response = await fetchImpl(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
      if (response.status === 200 && /^image\/jpeg/.test(response.headers.get("content-type") || "")) return;
    } catch {
      // Try again.
    }
  }
  throw new Error(`The card never became public at ${url}`);
}

// Instagram accepts JPEG only. The PNG stays the master copy.
function writeJpeg(png, jpg) {
  const attempts = [
    ["ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-pix_fmt", "yuvj420p", "-q:v", "2", jpg]],
    ["sips", ["-s", "format", "jpeg", "-s", "formatOptions", "92", png, "--out", jpg]],
  ];
  for (const [command, args] of attempts) {
    if (spawnSync(command, args, { stdio: "ignore" }).status === 0) return;
  }
  throw new Error("ffmpeg (or sips on a Mac) is required to make the JPEG for Instagram.");
}

async function output(values) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join("");
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, lines);
}

async function prepare(env, dryFlag) {
  const status = instagramStatus(env);
  console.log(status.ready ? `Instagram: ready (${status.via})` : `Instagram: skipped, ${status.reason}.`);
  const dry = dryFlag || !status.ready;
  if (dry) console.log(dryFlag ? "Dry run: nothing will be posted or committed." : "The Instagram secrets are not set, so this is a dry run.");

  const date = arizonaDate();
  const [jobs, posted] = [await readJobs(), await readPosted()];
  const today = postedToday(posted, date);
  if (!dry && today) {
    console.log(`Today's job is already handled: ${today.id}.`);
    return output({ mode: "none" });
  }

  const job = await pickJob(jobs, posted);
  if (!job) {
    console.log("No unposted job with a confirmed open apply link. Skipping today.");
    return output({ mode: "none" });
  }
  console.log(`Job: ${job.id}\nApply link confirmed open: ${job.applyUrl}`);

  const base = `${date}-${job.slug || job.id}`;
  const dir = path.join(ROOT, dry ? path.join("social", "out") : PUBLISHED_DIR);
  const png = path.join(dir, `${base}.png`);
  await mkdir(dir, { recursive: true });
  const model = cardModel(job, photoForJob(job, photoExists));
  // Headless Chrome sometimes stalls on a busy machine, so it gets a second try.
  await renderCard(model, png).catch(() => renderCard(model, png));
  writeJpeg(png, png.replace(/\.png$/, ".jpg"));
  const caption = captionFor(job);
  console.log(`Card: ${path.relative(ROOT, png)}\n\n--- Instagram ---\n${caption}`);

  if (dry) {
    await writeFile(path.join(dir, `${base}-instagram.txt`), caption);
    // Read-only account check, so wrong keys show up before anything is live.
    if (status.ready) {
      try {
        console.log(`Instagram: connected as ${(await checkInstagram(env)).username}`);
      } catch (error) {
        process.exitCode = 1;
        console.log(`::error::Instagram check failed: ${error.message}`);
      }
    }
    return output({ mode: "dry" });
  }

  // Claimed before posting: if a later step dies, the job is still never posted twice.
  await writePosted({ posts: [...posted.posts, claimEntry(job, date)] });
  return output({ mode: "live", id: job.id, image: `social/published/${base}.jpg` });
}

async function publish(env, id, imageUrl) {
  const posted = await readPosted();
  const entry = posted.posts.find((post) => post.id === id);
  if (entry?.results?.instagram?.status !== "pending" || !imageUrl) {
    throw new Error("Run prepare first, then pass --id and --image-url.");
  }
  const result = await attempt(async () => {
    const job = assertPostable(findJob(await readJobs(), id));
    await waitForImage(imageUrl);
    return publishInstagram({ env, imageUrl, caption: captionFor(job) });
  });
  await writePosted(recordResult(posted, id, result));
  await output({ status: result.status });
}

async function main(argv) {
  const value = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : "");
  if (argv[0] === "prepare") return prepare(process.env, argv.includes("--dry-run"));
  if (argv[0] === "publish") return publish(process.env, value("--id"), value("--image-url"));
  throw new Error("Usage: node social/publish.mjs prepare [--dry-run] | publish --id <job-id> --image-url <url>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`::error::${error.message || error}`);
    process.exit(1);
  });
}
