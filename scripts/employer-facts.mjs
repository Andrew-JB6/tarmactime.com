// Reads the minimum hours and the location from the employer's own posting when the
// newsletter left them out. Nothing is guessed: a page that does not state a value adds none.
import { paycomPosting } from "./job-fetchers.mjs";
import { checkJob, checkUrl, classify, isListed, statusKey } from "./job-status.mjs";
import { STATE_NAMES, bandForHours, stripTags, BANDS } from "./parse-issue.mjs";

const TIMEOUT = 20000;
const STATE_CODES = new Map(Object.entries(STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code]));

// iCIMS serves an empty frame at the public address and the posting itself inside it.
export function factsUrl(applyUrl) {
  const url = new URL(checkUrl(applyUrl));
  if (url.hostname.endsWith(".icims.com")) url.searchParams.set("in_iframe", "1");
  return url.toString();
}

function pageText(html) {
  return stripTags(String(html).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " "));
}

function jobPosting(body) {
  for (const [, json] of body.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(json);
      const nodes = [data, ...(Array.isArray(data) ? data : []), ...((data && data["@graph"]) || [])];
      const found = nodes.find((node) => node && node["@type"] === "JobPosting");
      if (found) return found;
    } catch {
      // One broken block does not hide the others.
    }
  }
  return null;
}

function stateCode(region) {
  const value = String(region || "").trim();
  return STATE_NAMES[value.toUpperCase()] ? value.toUpperCase() : STATE_CODES.get(value.toLowerCase()) || "";
}

const HOURS = "(\\d{1,2},\\d{3}|\\d{3,5})";
const TOTAL = "total(?:\\s+fixed[- ]wing)?(?:\\s+flight)?(?:\\s+(?:time|hours))";
const HOURS_PATTERNS = [
  // "Total Time: 500 hours", "Total time = 3000 hours", "Total Flight Time - 3500 hours", "total time of 1,500"
  new RegExp(`\\b${TOTAL}\\s*(?:\\([^)]*\\)\\s*)?(?:[:=–—-]|of|is)?\\s*(?:a\\s+)?(?:minimum(?:\\s+of)?\\s*:?\\s*)?${HOURS}\\b(?!\\s*(?:hours|hrs)?\\s*(?:preferred|desired|PIC|multi|turbine|jet|in\\b))`, "gi"),
  // "3,500 hours total time", "1500 fixed-wing total time", "2,500+ hours of total fixed-wing time"
  new RegExp(`\\b${HOURS}\\s*\\+?\\s*(?:hours|hrs)?\\s*(?:of\\s+)?(?:fixed[- ]wing\\s+)?(?:${TOTAL}|TT\\b)(?!\\s*(?:is\\s+)?(?:preferred|desired))`, "gi"),
];

export function readHours(text) {
  const found = HOURS_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)])
    .map((match) => ({ at: match.index, minHours: Number(match[1].replace(/,/g, "")), hoursText: match[0].trim() }))
    .filter((item) => item.minHours >= 100 && item.minHours <= 20000)
    .sort((a, b) => a.at - b.at)[0];
  return found ? { minHours: found.minHours, hoursText: found.hoursText } : {};
}

export function readLocation(posting, text) {
  const places = new Map();
  for (const place of [].concat((posting && posting.jobLocation) || [])) {
    const address = (place && place.address) || {};
    const city = String(address.addressLocality || "").trim();
    const state = stateCode(address.addressRegion);
    if (city && state) places.set(`${city}, ${state}`, state);
  }
  if (places.size === 1) {
    const [[location, state]] = places;
    return { location, state };
  }
  if (places.size) return {};
  // "Fractional Phenom SIC - All Airshare Markets": one posting for the whole network.
  const network = String((posting && posting.title) || "").match(/\bAll\s+(?:[A-Z][\w&'-]*\s+){0,3}(?:Markets|Bases|Locations)\b/);
  if (network) return { location: network[0], state: "" };
  const labeled = text.match(/\bLocation\s*:\s*([A-Z][A-Za-z.' -]{1,40}),\s*([A-Z]{2})\b/);
  return labeled && STATE_NAMES[labeled[2]] ? { location: `${labeled[1].trim()}, ${labeled[2]}`, state: labeled[2] } : {};
}

export function readFacts(body) {
  const posting = jobPosting(body);
  const listed = posting
    ? stripTags(stripTags([posting.description, posting.qualifications, posting.experienceRequirements].filter((part) => typeof part === "string").join(" ")))
    : "";
  const text = pageText(body);
  const hours = readHours(listed);
  return { ...(hours.minHours ? hours : readHours(text)), ...readLocation(posting, text) };
}

// The city of a street address, when every "City, ST 12345" on the page is in the same city.
export function readAddress(body) {
  const cities = new Map();
  for (const line of String(body).replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|span|a)>/gi, "\n").split("\n")) {
    const match = stripTags(line).match(/^(?:.*\d.*,\s*)?([A-Z][a-z]+(?:[ -][A-Z][a-z]+){0,3}),?\s+([A-Z]{2})\s+\d{5}\b/);
    if (match && STATE_NAMES[match[2]]) cities.set(`${match[1]}, ${match[2]}`, match[2]);
  }
  if (cities.size !== 1) return {};
  const [[location, state]] = cities;
  return { location, state };
}

async function fetchPage(url, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: "follow",
    headers: {
      Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": "Mozilla/5.0 (compatible; JobLinkCheck/1.0)",
    },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return { status: response.status, finalUrl: response.url || url, body: response.ok ? await response.text() : "" };
}

const lacksHours = (job) => !job.band;
const lacksPlace = (job) => !job.location;

// Fills only what is missing. A value from the newsletter always stays.
export function applyEmployerFacts(jobs, status) {
  return jobs.map((job) => {
    const facts = (status[statusKey(job)] || {}).facts;
    if (!facts) return job;
    const next = { ...job };
    if (lacksHours(job) && facts.minHours) {
      next.minHours = facts.minHours;
      next.hoursText = job.hoursText || facts.hoursText || "";
      next.band = bandForHours(facts.minHours);
      next.bandLabel = BANDS[next.band].label;
    }
    if (lacksPlace(job) && facts.location) {
      next.location = facts.location;
      next.state = job.state || facts.state || "";
    }
    return next;
  });
}

// Requests only the postings that still miss a value, and keeps what an earlier day read
// when a page is down. The facts are stored beside the link check in data/job-status.json.
export async function refreshFacts(jobs, status, now, fetchImpl = fetch) {
  const next = { ...status };
  for (const job of jobs) {
    const key = statusKey(job);
    if (!job.applyUrl || !isListed(job, status[key], now) || !(lacksHours(job) || lacksPlace(job))) continue;
    try {
      const page = await fetchPage(factsUrl(job.applyUrl), fetchImpl);
      // A closed posting, or a page that is not this posting, says nothing about the job.
      // Paycom HTML keeps JobPosting data after a job closes, so that check uses the live API.
      const verdict = paycomPosting(job.applyUrl)
        ? await checkJob(job, fetchImpl)
        : classify({ applyUrl: job.applyUrl, ...page, title: job.title });
      if (verdict !== "open") continue;
      let facts = readFacts(page.body);
      // An instructor works at the school, so the school's one address stands in for a missing
      // location. Other pilots are often based away from the office, so theirs stays blank.
      if (lacksPlace(job) && !facts.location && job.seat === "Instructor") {
        const contact = await fetchPage(new URL("/contact/", job.applyUrl).toString(), fetchImpl);
        facts = { ...facts, ...readAddress(contact.body) };
      }
      if (Object.keys(facts).length) next[key] = { ...next[key], facts: { ...(next[key] || {}).facts, ...facts } };
    } catch {
      // The page could not be read today.
    }
  }
  return next;
}
