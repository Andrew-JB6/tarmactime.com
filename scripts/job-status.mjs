// Decides which postings are still worth showing. No AI and no paid service: each
// apply link is requested once a day by the GitHub Actions job.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { postingKey, stripTags } from "./parse-issue.mjs";
import { checkAts } from "./job-ats.mjs";

const DAY = 24 * 60 * 60 * 1000;
// A one-off whose page cannot be reliably confirmed comes down this long after it was last verified.
export const ONE_OFF_VERIFY_DAYS = 14;
export const UNCONFIRMED_DAYS = 45;
// A confirmed posting survives this long without a new confirmation, so an outage does not hide it.
export const CONFIRMED_GRACE_DAYS = 7;
// Checks on this many separate days must say "closed" before a posting comes down.
export const CLOSED_STRIKES = 2;
const STRIKE_GAP = 12 * 60 * 60 * 1000;
const TIMEOUT = 20000;
const STATUS_FILE = path.join("data", "job-status.json");

const CLOSED_TEXT = new RegExp(
  [
    "no longer accepting applications",
    "(?:job|position|posting|listing) no longer exists",
    "job does not exist",
    "^\\W*filled\\s*[-–—:]",
    "(?:job|position|posting|listing|requisition|opportunity|role)(?: you[^.]{0,40})? (?:is|has been|was) (?:no longer (?:available|active|open|posted)|closed|filled|expired|removed)",
    "(?:job|position|posting|listing) has expired",
    "(?:job|position|posting|page) (?:could not be|cannot be|was not|not) found",
    "this (?:job|position) is not (?:currently )?(?:available|accepting)",
  ].join("|"),
  "i"
);

// Workday pages are empty without JavaScript. The same site answers this address with the posting.
export function checkUrl(applyUrl) {
  const url = new URL(applyUrl);
  const tenant = url.hostname.match(/^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/);
  const parts = url.pathname.split("/").filter(Boolean);
  if (tenant && /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] || "")) parts.shift();
  if (tenant && parts.length >= 3 && /^(details|job)$/.test(parts[1])) {
    return `${url.origin}/wday/cxs/${tenant[1]}/${parts[0]}/job/${parts.slice(2).join("/")}`;
  }
  url.hash = "";
  return url.toString();
}

// The number or code that marks an address as one posting rather than a careers page.
export function postingId(applyUrl) {
  const url = new URL(applyUrl);
  const ids = `${url.pathname}${url.search}`.match(/\d{4,}/g) || [];
  if (ids.length) return ids.sort((a, b) => b.length - a.length)[0];
  const code = url.pathname.match(/\/(?:job|apply)\/([A-Za-z0-9]{8,12})(?:\/|$)/);
  if (code) return code[1];
  // A page named for one posting: /jobs/pic-citation-xls-3/ but not /careers/current-openings/.
  const named = url.pathname.match(/\/(?:jobs?|careers?|o)\/([a-z0-9]+(?:-[a-z0-9]+)+)\/?$/i);
  return named && !/opening|opportunit|position|listing|careers/i.test(named[1]) ? named[1] : "";
}

// A page confirms a posting when it carries most of the words in the title.
export function mentionsTitle(text, title) {
  const page = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const words = [...new Set(title.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" "))].filter(
    (word) => word.length > 1 && !["the", "and", "in", "of", "for", "to", "time"].includes(word)
  );
  const same = {
    sic: ["second in command", "first officer", "co pilot"],
    pic: ["pilot in command", "captain"],
    captain: ["pilot in command", "pic"],
    second: ["sic", "first officer"],
    command: ["sic", "pic", "captain", "first officer"],
    first: ["sic", "second in command"],
    officer: ["sic", "second in command"],
  };
  const hits = words.filter((word) =>
    [word, ...(same[word] || [])].some((form) => page.includes(` ${form} `))
  ).length;
  return words.length > 0 && hits / words.length >= 0.6;
}

// Phenom career sites (Flexjet) carry a hidden "has been filled" message in every page, open or
// not. The posting is in the page's own data: one hit when it is open, none when it is gone.
export function embeddedPosting(body) {
  const marker = '"jobDetail":{';
  const start = body.indexOf(marker);
  if (start < 0) return null;
  const from = start + marker.length - 1;
  let depth = 0;
  let quoted = false;
  for (let at = from; at < body.length; at += 1) {
    const char = body[at];
    if (quoted) {
      if (char === "\\") at += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(from, at + 1));
        } catch {
          return {};
        }
      }
    }
  }
  return {};
}

function classifyEmbedded(detail, id, title) {
  if (detail.status !== 200) return "unknown";
  if (detail.hits === 0) return "closed";
  const job = (detail.data && detail.data.job) || {};
  // Notes such as "(home-based)" are ours, not part of the employer's title.
  const ownTitle = title.replace(/\([^)]*\)/g, " ");
  return [job.jobId, job.reqId].map(String).includes(id) && mentionsTitle(`${job.title || ""}`, ownTitle)
    ? "open"
    : "unknown";
}

// "open", "closed", or "unknown". Unknown never takes a posting down by itself.
export function classify({ applyUrl, finalUrl = applyUrl, status, body = "", title }) {
  if (status === 404 || status === 410) return "closed";
  if (status < 200 || status >= 300) return "unknown";
  const text = stripTags(body.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " "));
  const id = postingId(applyUrl);
  if (!id) return "unknown";
  const embedded = embeddedPosting(body);
  if (embedded) return classifyEmbedded(embedded, id, title);
  if (CLOSED_TEXT.test(text)) return "closed";
  if (/sorry,? this position has been filled/i.test(text)) return "closed";
  // Paycom's HTML keeps JobPosting JSON-LD after a job closes. Open/closed is decided in checkJob.
  if (new URL(applyUrl).hostname.endsWith("paycomonline.net")) return "unknown";
  if (/JobNotFound/i.test(finalUrl)) return "closed";
  if (!mentionsTitle(text, title)) return "unknown";
  // Sent from one posting to a general page that merely lists similar jobs.
  if (!`${finalUrl}`.includes(id) && !body.includes(id)) return "unknown";
  return "open";
}

export async function checkJobDetail(job, fetchImpl = fetch) {
  try {
    const ats = await checkAts(job, fetchImpl);
    if (ats) return ats;
    const target = checkUrl(job.applyUrl);
    const response = await fetchImpl(target, {
      redirect: "follow",
      headers: {
        Accept: target.includes("/wday/cxs/") ? "application/json" : "text/html,application/xhtml+xml,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (compatible; JobLinkCheck/1.0)",
      },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const body = response.ok || response.status === 404 || response.status === 410 ? await response.text() : "";
    const result = classify({
      applyUrl: job.applyUrl,
      finalUrl: response.url || target,
      status: response.status,
      body,
      title: job.title,
    });
    const reliable = result !== "unknown";
    return { result, method: "page", reliable };
  } catch {
    return { result: "unknown", method: "page", reliable: false };
  }
}

export async function checkJob(job, fetchImpl = fetch) {
  return (await checkJobDetail(job, fetchImpl)).result;
}

export function nextEntry(previous = {}, result, now, { reliable = result === "open" } = {}) {
  const entry = { ...previous, checked: new Date(now).toISOString(), result };
  if (result === "open") {
    entry.lastOpen = entry.checked;
    if (reliable) entry.lastVerifiedOpen = entry.checked;
    entry.strikes = 0;
    delete entry.lastStrike;
  } else if (result === "closed") {
    // Two runs on one day count once.
    const last = Date.parse(previous.lastStrike || "");
    if (!(now - last < STRIKE_GAP)) {
      entry.strikes = (previous.strikes || 0) + 1;
      entry.lastStrike = entry.checked;
    }
  }
  return entry;
}

export function isListed(job, entry, now, { checkedThisRun = false } = {}) {
  if (entry && (entry.strikes || 0) >= CLOSED_STRIKES) return false;
  // An employer feed is the source of truth: a job it still lists stays up.
  if (job.feed) return true;
  if (!entry) return now - Date.parse(job.issueDate) < UNCONFIRMED_DAYS * DAY;
  const verified = Date.parse(entry.lastVerifiedOpen || entry.lastOpen || "");
  if (verified && now - verified <= ONE_OFF_VERIFY_DAYS * DAY) return true;
  // UNKNOWN alone never removes a one-off during the first 14 days.
  if (now - Date.parse(job.issueDate) <= ONE_OFF_VERIFY_DAYS * DAY) return true;
  // A rebuild that skipped the checker keeps the previous 45-day unconfirmed window,
  // so old jobs already off the board do not return.
  if (!checkedThisRun) return now - Date.parse(job.issueDate) < UNCONFIRMED_DAYS * DAY;
  return false;
}

// Old postings that are already down and never confirmed are not requested again.
function worthChecking(job, entry, now) {
  if (!entry) return true;
  return isListed(job, entry, now) || now - Date.parse(job.issueDate) < 2 * UNCONFIRMED_DAYS * DAY;
}

// Two seats can share one address, so the seat is part of the key.
export function statusKey(job) {
  return [postingKey(job.applyUrl), job.seat].filter(Boolean).join(" ");
}

export async function refreshStatus(jobs, status, now, fetchImpl = fetch, limit = 6) {
  const next = {};
  for (const job of jobs) {
    const key = statusKey(job);
    if (status[key]) next[key] = status[key];
  }
  const queue = jobs.filter((job) => job.applyUrl && worthChecking(job, status[statusKey(job)], now));
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const detail = await checkJobDetail(job, fetchImpl);
        next[statusKey(job)] = nextEntry(status[statusKey(job)], detail.result, now, { reliable: detail.reliable });
      }
    })
  );
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}

export async function readStatus(root) {
  try {
    return JSON.parse(await readFile(path.join(root, STATUS_FILE), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

export async function writeStatus(root, status) {
  await writeFile(path.join(root, STATUS_FILE), JSON.stringify(status, null, 2) + "\n");
}
