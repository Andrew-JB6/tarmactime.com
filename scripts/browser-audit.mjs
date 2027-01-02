#!/usr/bin/env node
// Headless-browser audit of every listing on the public board. Used by the Sunday workflow.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mentionsTitle, postingId } from "./job-status.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jobs = JSON.parse(await readFile(path.join(ROOT, "data", "jobs.json"), "utf8")).jobs;
const outDir = path.join(ROOT, "audit");
await mkdir(outDir, { recursive: true });

const CLOSED_TEXT =
  /we couldn.?t find this job|sorry,? this position has been filled|this position has been filled|job not found|job posting not found|no longer accepting applications|(?:job|position|posting|listing) no longer exists|job does not exist|(?:job|position|posting|page) (?:could not be|cannot be|was not|not) found|page not found|this job posting is no longer available|jobnotfound/i;
const BLOCKED_TEXT = /captcha|cf-challenge|attention required|access denied|verify you are (?:a )?human|unusual traffic|pardon our interruption|just a moment/i;
const APPLY_TEXT = /\b(apply(?: now| for this job| for this position)?|submit application|start application|apply online)\b/i;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyRendered(job, { status, finalUrl, title, text, html, error }) {
  if (error) return { verdict: "unknown", reason: /timeout/i.test(error) ? "timeout" : String(error).slice(0, 180) };
  if (status === 404 || status === 410) return { verdict: "closed", reason: `http ${status}` };
  if (status === 401 || status === 403 || status === 429) return { verdict: "unknown", reason: `http ${status}` };
  if (status && (status < 200 || status >= 400)) return { verdict: "unknown", reason: `http ${status}` };
  const visible = `${title}\n${text}`;
  if (BLOCKED_TEXT.test(visible) && !mentionsTitle(text, job.title) && !APPLY_TEXT.test(text)) {
    return { verdict: "unknown", reason: "blocked or login wall" };
  }
  if (/jobnotfound/i.test(finalUrl) || CLOSED_TEXT.test(`${text}\n${title}`)) {
    return { verdict: "closed", reason: "closed or not-found page" };
  }
  const id = postingId(job.applyUrl);
  const titleOnPage = mentionsTitle(text, job.title) || mentionsTitle(title, job.title);
  const applyOnPage = APPLY_TEXT.test(text);
  const idOnPage = Boolean(id && (`${finalUrl}`.includes(id) || html.includes(id) || text.includes(id)));
  if (titleOnPage && (applyOnPage || idOnPage || /\.pdf(?:$|\?)/i.test(job.applyUrl))) {
    return { verdict: "open", reason: applyOnPage ? "title and apply shown" : "matching posting shown" };
  }
  if (titleOnPage && text.replace(/\s+/g, " ").trim().length > 200) return { verdict: "open", reason: "matching title shown" };
  return { verdict: "unknown", reason: "could not confirm posting" };
}

async function pdfText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) return { status: response.status, text: "" };
  const tmp = path.join("/tmp", `audit-${Date.now()}.pdf`);
  await writeFile(tmp, Buffer.from(await response.arrayBuffer()));
  const extracted = spawnSync("pdftotext", ["-q", tmp, "-"], { encoding: "utf8" });
  return { status: response.status, text: extracted.stdout || "" };
}

const saved = {};
const hostLocks = new Map();
function withHost(host, fn) {
  const prev = hostLocks.get(host) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  hostLocks.set(
    host,
    prev.then(() => next)
  );
  return prev.then(fn).finally(async () => {
    await sleep(800);
    release();
  });
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-dev-shm-usage", "--no-sandbox"],
});
let index = 0;
async function worker() {
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  while (index < jobs.length) {
    const job = jobs[index++];
    const host = (() => {
      try {
        return new URL(job.applyUrl).hostname;
      } catch {
        return "invalid";
      }
    })();
    await withHost(host, async () => {
      try {
        if (/\.pdf(?:$|\?)/i.test(job.applyUrl)) {
          const pdf = await pdfText(job.applyUrl);
          const classified = classifyRendered(job, {
            status: pdf.status,
            finalUrl: job.applyUrl,
            title: job.title,
            text: pdf.text,
            html: pdf.text,
          });
          saved[job.slug] = { slug: job.slug, employer: job.employer, title: job.title, applyUrl: job.applyUrl, feed: job.feed || "", ...classified, status: pdf.status };
          return;
        }
        const response = await page.goto(job.applyUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
        try {
          await page.waitForFunction(
            () => {
              const text = ((document.body && document.body.innerText) || "").replace(/\s+/g, " ");
              return /apply|filled|not found|no longer|requisition|job description|pilot/i.test(text) && text.length > 250;
            },
            { timeout: 12000 }
          );
        } catch {
          await page.waitForTimeout(2500);
        }
        const text = await page.evaluate(() => document.body?.innerText || "");
        const html = await page.content();
        const classified = classifyRendered(job, {
          status: response?.status() || 0,
          finalUrl: page.url(),
          title: await page.title(),
          text,
          html,
        });
        saved[job.slug] = {
          slug: job.slug,
          employer: job.employer,
          title: job.title,
          applyUrl: job.applyUrl,
          feed: job.feed || "",
          host,
          status: response?.status() || 0,
          finalUrl: page.url(),
          ...classified,
        };
      } catch (error) {
        saved[job.slug] = {
          slug: job.slug,
          employer: job.employer,
          title: job.title,
          applyUrl: job.applyUrl,
          feed: job.feed || "",
          verdict: "unknown",
          reason: String(error.message || error).slice(0, 180),
        };
      }
    });
  }
  await context.close();
}

await Promise.all(Array.from({ length: 3 }, () => worker()));
await browser.close();
const stamp = new Date().toISOString().slice(0, 10);
const outFile = path.join(outDir, `closed-jobs-audit-${stamp}.json`);
await writeFile(outFile, JSON.stringify({ checkedAt: new Date().toISOString(), postingCount: jobs.length, jobs: saved }, null, 2) + "\n");
console.log(outFile);
