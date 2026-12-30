#!/usr/bin/env node
// Daily auto-publishing, run by .github/workflows/social-publish.yml.
//   prepare [--dry-run]                    Pick a job, render the card, claim it in posted.json
//   publish --id <job-id> --image-url <u>  Post the claimed job and record the results
// See social/PUBLISHING.md.

import { spawnSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkJob } from "../scripts/job-status.mjs";
import { cardModel, photoForJob } from "./card.mjs";
import { instagramCaption, xCaption } from "./captions.mjs";
import { ROOT, arizonaDate, assertPostable, findJob, readJobs, readPosted, unpostedJobs, writePosted } from "./jobs.mjs";
import { checkInstagram, checkX, platformStatus, publishInstagram, publishX, readyPlatforms, xIncludesUrl } from "./platforms.mjs";
import { photoExists, renderCard } from "./render.mjs";

export const PUBLISHED_DIR = path.join("social", "published");
const INSTAGRAM_CAPTION_LIMIT = 2200;
const CHECK_BATCH = 5;

export function captionsFor(job, env) {
  const instagram = instagramCaption(job);
  if (instagram.length > INSTAGRAM_CAPTION_LIMIT) throw new Error("Instagram caption is too long.");
  return { instagram, x: xCaption(job, { includeUrl: xIncludesUrl(env) }) };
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
export async function pickJob(jobs, posted, { env = {}, check = checkJob, log = console.log } = {}) {
  const candidates = unpostedJobs(jobs, posted).filter((job) => {
    try {
      assertPostable(job);
      captionsFor(job, env);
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

// One job a day. A second run on the same day only fills in platforms that definitely did not post.
export function planDay(posted, date, ready) {
  const entry = (posted.posts || []).find((post) => post.date === date);
  if (!entry) return { action: "new", platforms: ready };
  const platforms = entry.results
    ? ready.filter((name) => ["failed", "skipped", undefined].includes(entry.results[name]?.status))
    : [];
  return platforms.length ? { action: "resume", entry, platforms } : { action: "done", entry, platforms };
}

export function claimEntry(job, date, status) {
  const results = {};
  for (const [name, state] of Object.entries(status)) {
    results[name] = state.ready ? { status: "pending" } : { status: "skipped" };
  }
  return {
    id: job.id,
    slug: job.slug,
    employer: job.employer,
    title: job.title,
    date,
    platforms: [],
    card: `${PUBLISHED_DIR}/${date}-${job.slug || job.id}.png`,
    results,
  };
}

// Records what happened. If nothing went out anywhere, the job is released so it can be tried again.
export function recordResults(posted, id, results) {
  const posts = [];
  for (const entry of posted.posts || []) {
    if (entry.id !== id) {
      posts.push(entry);
      continue;
    }
    const merged = { ...entry.results, ...results };
    const platforms = Object.keys(merged).filter((name) => merged[name].status === "posted");
    if (Object.values(merged).every(({ status }) => status === "failed" || status === "skipped")) continue;
    posts.push({ ...entry, platforms, results: merged });
  }
  return { posts };
}

// Each platform runs on its own, so one failure never stops the other.
export async function publishAll({ platforms, status, publishers, log = console.log }) {
  const results = {};
  for (const [name, state] of Object.entries(status)) {
    if (!state.ready) {
      log(`Skipping ${name}: ${state.reason}.`);
      continue;
    }
    if (!platforms.includes(name)) {
      log(`Skipping ${name}: already handled today.`);
      continue;
    }
    try {
      const { id, url } = await publishers[name]();
      results[name] = { status: "posted", id, url };
      log(`Posted to ${name}: ${url || id}`);
    } catch (error) {
      results[name] = { status: error.unconfirmed ? "unconfirmed" : "failed", error: String(error.message).slice(0, 300) };
      log(`::error::${name} ${results[name].status}: ${results[name].error.replace(/\s+/g, " ")}`);
    }
  }
  return results;
}

export async function waitForImage(url, { fetchImpl = fetch, tries = 30, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    if (attempt) await sleep(5000);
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
  const status = platformStatus(env);
  const ready = readyPlatforms(env);
  for (const [name, state] of Object.entries(status)) {
    console.log(state.ready ? `${name}: ready (${state.via})` : `${name}: will be skipped, ${state.reason}.`);
  }
  const dry = dryFlag || ready.length === 0;
  if (dry) console.log(dryFlag ? "Dry run: nothing will be posted or committed." : "No platform has its secrets yet, so this is a dry run.");

  const date = arizonaDate();
  const [jobs, posted] = [await readJobs(), await readPosted()];
  const plan = dry ? { action: "new" } : planDay(posted, date, ready);
  if (plan.action === "done") {
    console.log(`Today's job is already handled: ${plan.entry.id}.`);
    return output({ mode: "none" });
  }

  let job;
  if (plan.action === "resume") {
    job = findJob(jobs, plan.entry.id);
    if (!job || (await checkJob(job)) !== "open") {
      console.log(`${plan.entry.id} is no longer confirmed open, so it will not go to ${plan.platforms.join(", ")}.`);
      return output({ mode: "none" });
    }
    console.log(`Finishing today's job on ${plan.platforms.join(", ")}: ${job.id}`);
  } else {
    job = await pickJob(jobs, posted, { env });
    if (!job) {
      console.log("No unposted job with a confirmed open apply link. Skipping today.");
      return output({ mode: "none" });
    }
    console.log(`Job: ${job.id}\nApply link confirmed open: ${job.applyUrl}`);
  }

  const base = `${date}-${job.slug || job.id}`;
  const dir = path.join(ROOT, dry ? path.join("social", "out") : PUBLISHED_DIR);
  const png = path.join(dir, `${base}.png`);
  if (plan.action === "new") {
    await mkdir(dir, { recursive: true });
    const model = cardModel(job, photoForJob(job, photoExists));
    // Headless Chrome sometimes stalls on a busy machine, so it gets a second try.
    await renderCard(model, png).catch(() => renderCard(model, png));
    writeJpeg(png, png.replace(/\.png$/, ".jpg"));
    console.log(`Card: ${path.relative(ROOT, png)}`);
  }
  const captions = captionsFor(job, env);
  console.log(`\n--- Instagram ---\n${captions.instagram}\n--- X ---\n${captions.x}\n`);

  if (dry) {
    await writeFile(path.join(dir, `${base}-instagram.txt`), captions.instagram);
    await writeFile(path.join(dir, `${base}-x.txt`), captions.x);
    // Read-only account checks, so wrong keys show up before anything is live.
    let bad = false;
    for (const [name, check] of [["instagram", checkInstagram], ["x", checkX]]) {
      if (!status[name].ready) continue;
      try {
        console.log(`${name}: connected as ${(await check(env)).username}`);
      } catch (error) {
        bad = true;
        console.log(`::error::${name} check failed: ${error.message}`);
      }
    }
    if (bad) process.exitCode = 1;
    return output({ mode: "dry" });
  }

  if (plan.action === "new") {
    // Claimed before posting: if a later step dies, the job is still never posted twice.
    await writePosted({ posts: [...posted.posts, claimEntry(job, date, status)] });
  }
  return output({ mode: "live", id: job.id, image: path.posix.join("social/published", `${path.basename(plan.entry?.card || png, ".png")}.jpg`) });
}

async function publish(env, id, imageUrl) {
  const posted = await readPosted();
  const entry = posted.posts.find((post) => post.id === id);
  const job = assertPostable(findJob(await readJobs(), id));
  if (!entry?.results || !imageUrl) throw new Error("Run prepare first, then pass --id and --image-url.");
  const status = platformStatus(env);
  const platforms = readyPlatforms(env).filter((name) =>
    ["pending", "failed", "skipped", undefined].includes(entry.results[name]?.status)
  );
  const captions = captionsFor(job, env);
  const results = await publishAll({
    platforms,
    status,
    publishers: {
      instagram: async () => {
        await waitForImage(imageUrl);
        return publishInstagram({ env, imageUrl, caption: captions.instagram });
      },
      x: async () =>
        publishX({ env, caption: captions.x, image: await readFile(path.join(ROOT, entry.card.replace(/\.png$/, ".jpg"))) }),
    },
  });
  await writePosted(recordResults(posted, id, results));
  const failed = Object.keys(results).filter((name) => results[name].status !== "posted");
  await output({ failed: failed.join(" ") });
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
