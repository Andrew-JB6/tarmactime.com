// Reads the employer job feeds listed in scripts/job-sources.json, keeps the pilot roles, and
// turns each opening into the same entry format as data/sourced-jobs.json. Feeds are only fetched
// when the refresh checks links (CHECK_LINKS=1). The last good result of each feed is saved in
// data/feed-jobs.json, so a failing feed keeps its jobs and an offline rebuild uses the saved copy.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { slugify } from "./html-utils.mjs";
import { postingKey, sourcedJob, stripTags, STATE_NAMES } from "./parse-issue.mjs";
import { readHours } from "./employer-facts.mjs";
import { FETCHERS, politeFetch } from "./job-fetchers.mjs";

const CONFIG_FILE = path.join("scripts", "job-sources.json");
const CACHE_FILE = path.join("data", "feed-jobs.json");

const PILOT = /\b(pilots?|captains?|first officers?|second[- ]in[- ]command|pilot[- ]in[- ]command|co-?pilots?|sic|pic|flight instructors?|cfi|cfii|mei)\b/i;
const NOT_PILOT = new RegExp(
  "\\b(mechanics?|technicians?|a&p|attendants?|dispatch(?:er)?s?|schedul\\w*|coordinator|recruit\\w*|sales|analyst|" +
    "simulator|sim instructor|ground (?:school )?instructor|drones?|uas|uav|suas|unmanned|remote(?:ly)? pilot\\w*|" +
    "interns?|internship|cadet|harbou?r pilot|pilot (?:plant|program manager|project|car|boat|study)|" +
    "tug|vessel|marine|deckhand|police|sheriff|fire captain|security|nurse|paramedic|assistant to|administrat\\w*|" +
    "specialist|planner|engineer(?!.*\\bflight\\b)|talent (?:community|pool)|(?:hiring|pilot) pool|general (?:pilot )?application|skillbridge|pathway|future opportunit\\w*|pipeline interest)\\b",
  "i"
);

export function isPilotTitle(title, feed = {}) {
  const text = String(title || "");
  if (feed.include && new RegExp(feed.include, "i").test(text)) return true;
  if (feed.exclude && new RegExp(feed.exclude, "i").test(text)) return false;
  return PILOT.test(text) && !NOT_PILOT.test(text);
}

const STATE_BY_NAME = new Map(Object.entries(STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code]));

export function usState(region) {
  const value = String(region || "").replace(/^US-/i, "").trim();
  const code = STATE_NAMES[value.toUpperCase()] ? value.toUpperCase() : STATE_BY_NAME.get(value.toLowerCase()) || "";
  return code === "ON" ? "" : code;
}

// "Tampa, FL". Returns null for an opening outside the United States.
export function place(raw, feed = {}) {
  const country = String(raw.country || "").trim();
  if (country && !/^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(country)) return null;
  // "Conroe, TX (KCXO)" in a city field is just Conroe.
  const city = String(raw.city || "").split(",")[0].replace(/\(.*$/, "").replace(/\s+/g, " ").trim();
  const state = usState(raw.state);
  if (state) return { location: city ? `${city}, ${state}` : STATE_NAMES[state], state };
  // A region that is not a US state, or no sign of the country at all, is not taken on trust.
  if (!country && !feed.usOnly) return null;
  return { location: "", state: "" };
}

function sameUrl(url) {
  const key = postingKey(url).replace(/\/+$/, "");
  try {
    return decodeURIComponent(key).toLowerCase();
  } catch {
    return key.toLowerCase();
  }
}

// A hand-checked opening and a feed can list the same posting. The hand-checked entry stands,
// and the feed confirms it is still open.
export function mergeFeedJobs(sourced, feedJobs) {
  const listed = new Map(feedJobs.map((job) => [sameUrl(job.applyUrl), job]));
  const own = new Set(sourced.map((job) => sameUrl(job.applyUrl)));
  return [
    ...sourced.map((job) => {
      const found = listed.get(sameUrl(job.applyUrl));
      return found ? { ...job, feed: found.feed, feedSeen: found.feedSeen } : job;
    }),
    ...feedJobs.filter((job) => !own.has(sameUrl(job.applyUrl))),
  ];
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function readFeedConfig(root) {
  return (await readJson(path.join(root, CONFIG_FILE), {})).feeds || [];
}

function tail(url) {
  const digits = String(url).match(/\d{4,}/g);
  if (digits) return digits[digits.length - 1];
  return slugify(String(url).replace(/\/+$/, "").split("/").pop()).slice(-8);
}

// A slug never changes once an address has one, on the board or in the saved copy.
function assignSlug(entry, known, taken) {
  const before = known.get(sameUrl(entry.applyUrl));
  if (before) {
    taken.add(before.slug);
    return { ...entry, slug: before.slug, added: before.added };
  }
  const base = slugify(`${entry.title}-${entry.employer}-${entry.location}`) || "pilot-job";
  let slug = taken.has(base) ? `${base}-${tail(entry.applyUrl)}` : base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${tail(entry.applyUrl)}-${n}`;
  taken.add(slug);
  return { ...entry, slug };
}

// One opening from a fetcher as a data/sourced-jobs.json entry. Null when it is not a US pilot job.
export function feedEntry(feed, raw, now) {
  const title = stripTags(raw.title).replace(/\s+/g, " ").trim();
  if (!title || !raw.url || !isPilotTitle(title, feed)) return null;
  const where = place(raw, feed);
  if (!where) return null;
  const hours = readHours(stripTags(stripTags(raw.description || "")));
  const entry = {
    employer: feed.employer,
    title,
    location: where.location,
    state: where.state,
    ...(feed.operation ? { operation: feed.operation } : {}),
    ...(hours.minHours ? { minHours: hours.minHours, hoursText: hours.hoursText } : {}),
    ...(raw.payMin >= 15000 ? { payMin: raw.payMin, payMax: raw.payMax >= raw.payMin ? raw.payMax : raw.payMin } : {}),
    ...(raw.posted ? { posted: String(raw.posted).slice(0, 10) } : {}),
    applyUrl: raw.url,
    added: new Date(now).toISOString(),
  };
  return entry;
}

export async function fetchFeed(feed, { fetchImpl = fetch, now = Date.now(), saved = [] } = {}) {
  const fetcher = FETCHERS[feed.type];
  if (!fetcher) throw new Error(`Unknown feed type ${feed.type}`);
  const before = new Map(saved.map((entry) => [sameUrl(entry.applyUrl), entry]));
  const openings = await fetcher.list(feed, fetchImpl);
  const entries = [];
  for (const opening of openings) {
    if (!isPilotTitle(stripTags(opening.title), feed)) continue;
    const old = before.get(sameUrl(opening.url));
    let full = opening;
    let complete = true;
    // The description is read once. After that the saved values stand.
    if (fetcher.detail && !old?.detailed) {
      try {
        full = { ...opening, ...(await fetcher.detail(opening, feed, fetchImpl)) };
      } catch {
        complete = false;
      }
    }
    const entry = feedEntry(feed, full, now);
    if (!entry) continue;
    if (old?.detailed) {
      if (fetcher.slugTitle) entry.title = old.title;
      for (const key of ["minHours", "hoursText", "payMin", "payMax", "location", "state", "posted"]) {
        if (old[key] !== undefined && (fetcher.detail || entry[key] === undefined)) entry[key] = old[key];
      }
    }
    if (complete) entry.detailed = true;
    entries.push(entry);
  }
  return entries;
}

async function previousBoard(root) {
  const board = await readJson(path.join(root, "data", "jobs.json"), {});
  const sourced = await readJson(path.join(root, "data", "sourced-jobs.json"), {});
  const known = new Map();
  const taken = new Set((sourced.jobs || []).map((job) => job.slug));
  for (const job of board.jobs || []) {
    taken.add(job.slug);
    if (job.applyUrl) known.set(sameUrl(job.applyUrl), { slug: job.slug, added: job.issueDate });
  }
  return { known, taken };
}

// The jobs of every configured feed, in the shape of the rest of the board.
export function feedDropUnsafe(previousCount, nextCount) {
  if (previousCount > 0 && nextCount === 0) return "returned 0 jobs";
  if (previousCount > 0 && nextCount < previousCount * 0.5) return `dropped from ${previousCount} to ${nextCount}`;
  return "";
}

export function urlBelongsToFeed(applyUrl, feed, job = {}) {
  if (job.feed && job.feed === feed.id) return true;
  const url = String(applyUrl || "");
  try {
    const parsed = new URL(url);
    if (feed.type === "paycom") return parsed.hostname.endsWith("paycomonline.net") && url.toUpperCase().includes(String(feed.portal || "").toUpperCase());
    if (feed.type === "paylocity") {
      return /recruiting\.paylocity\.com/i.test(parsed.hostname) && (!job.employer || job.employer === feed.employer);
    }
    if (feed.type === "greenhouse") return url.includes(`/${feed.board}/`) || (feed.board === "nicholas-air-flight-crew" && /nicholasair\.com/i.test(parsed.hostname));
    if (feed.type === "lever") return url.includes(`jobs.lever.co/${feed.board}/`);
    if (feed.type === "applytojob") return parsed.hostname === `${feed.board}.applytojob.com`;
    if (feed.type === "bamboohr") return parsed.hostname === `${feed.board}.bamboohr.com`;
    if (feed.type === "rippling") return url.includes(`ats.rippling.com/${feed.board}/`);
    if (feed.type === "smartrecruiters") return url.includes(`smartrecruiters.com/${feed.board}/`);
    if (feed.type === "workday") return parsed.hostname === feed.host;
    if (feed.type === "successfactors") return parsed.hostname === feed.host && (!feed.only || url.includes(feed.only));
    if (feed.type === "adp") return parsed.hostname.endsWith("adp.com") && url.includes(`cid=${feed.cid}`);
    if (feed.type === "ukg") return parsed.hostname === feed.host && url.includes(`/${feed.company}/`) && url.includes(feed.board);
    if (feed.type === "workgr8") return parsed.hostname === `${feed.board}.workgr8.com`;
    if (feed.type === "html") {
      const hosts = []
        .concat(feed.url || [])
        .map((item) => {
          try {
            return new URL(String(item).replace("{page}", "1")).hostname;
          } catch {
            return "";
          }
        })
        .filter(Boolean);
      return hosts.includes(parsed.hostname);
    }
  } catch {
    return false;
  }
  return false;
}

export async function readFeedJobs(root, { fetch: live = false, fetchImpl = fetch, now = Date.now(), sleep } = {}) {
  const feeds = await readFeedConfig(root);
  if (!feeds.length) return [];
  const cache = await readJson(path.join(root, CACHE_FILE), { feeds: {} });
  const results = new Map();
  const attempts = {};
  if (live) {
    // Feeds that have waited longest for a good read go first, so a rate limit does not starve the
    // same ones every day.
    const lastGood = (feed) => (cache.feeds[feed.id] && !cache.feeds[feed.id].lastError ? cache.feeds[feed.id].lastSuccessAt || "" : "");
    const queue = [...feeds].sort((a, b) => lastGood(a).localeCompare(lastGood(b)));
    const polite = politeFetch(fetchImpl, { sleep });
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let feed = queue.shift(); feed; feed = queue.shift()) {
          const saved = cache.feeds[feed.id]?.jobs || [];
          const previousCount = cache.feeds[feed.id]?.lastSuccessCount ?? saved.length;
          try {
            const fresh = await fetchFeed(feed, { fetchImpl: polite, now, saved });
            const unsafe = feedDropUnsafe(previousCount, fresh.length);
            if (unsafe) {
              attempts[feed.id] = { ok: false, error: unsafe };
              console.warn(`::warning::Feed ${feed.id} ${unsafe}; keeping its last result`);
            } else {
              results.set(feed.id, fresh);
              attempts[feed.id] = { ok: true, count: fresh.length };
            }
          } catch (error) {
            attempts[feed.id] = { ok: false, error: error.message };
            console.warn(`::warning::Feed ${feed.id} failed, keeping its last result: ${error.message}`);
          }
        }
      })
    );
  }

  const { known, taken } = await previousBoard(root);
  for (const stored of Object.values(cache.feeds)) {
    for (const entry of stored.jobs || []) {
      known.set(sameUrl(entry.applyUrl), { slug: entry.slug, added: entry.added });
      taken.add(entry.slug);
    }
  }

  const next = { feeds: {} };
  const jobs = [];
  const seen = new Set();
  // Config order decides which feed keeps a posting that two of them list.
  for (const feed of feeds) {
    const fresh = results.get(feed.id);
    const stored = cache.feeds[feed.id];
    if (!fresh && !stored) continue;
    const fetchedAt = fresh ? new Date(now).toISOString() : stored.fetchedAt;
    const list = (fresh ? fresh.map((entry) => assignSlug(entry, known, taken)) : stored.jobs).filter((entry) => {
      const key = sameUrl(entry.applyUrl);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    list.sort((a, b) => a.slug.localeCompare(b.slug));
    const lastSuccessAt = fresh ? fetchedAt : stored.lastSuccessAt || stored.fetchedAt;
    const lastSuccessCount = fresh ? list.length : stored.lastSuccessCount ?? list.length;
    next.feeds[feed.id] = {
      fetchedAt,
      lastSuccessAt,
      lastSuccessCount,
      lastAttemptAt: live ? new Date(now).toISOString() : stored.lastAttemptAt || stored.fetchedAt,
      lastError: attempts[feed.id]?.ok === false ? attempts[feed.id].error : "",
      jobs: list,
    };
    for (const entry of list) {
      jobs.push({ ...sourcedJob(entry), feed: feed.id, feedSeen: fetchedAt, sourceType: "feed" });
    }
  }
  if (live) {
    await mkdir(path.join(root, "data"), { recursive: true });
    await writeFile(path.join(root, CACHE_FILE), JSON.stringify(next, null, 2) + "\n");
  }
  return jobs;
}

export async function readFeedCacheFile(root) {
  return readJson(path.join(root, CACHE_FILE), { feeds: {} });
}

// A successful feed is the source of truth for jobs that came from that feed.
// An empty saved list is not enough to take an employer's other openings down.
export function missingFromSuccessfulFeed(job, feeds, cache) {
  if (!job.feed) return false;
  const feed = feeds.find((item) => item.id === job.feed);
  if (!feed) return false;
  const stored = cache.feeds?.[feed.id];
  if (!stored || stored.lastError) return false;
  if (!(stored.jobs || []).length) return false;
  const listed = new Set((stored.jobs || []).map((entry) => sameUrl(entry.applyUrl)));
  return !listed.has(sameUrl(job.applyUrl));
}
