// Caption builders for Instagram, LinkedIn, and X job posts.
// Facts come only from the job record. Callers may enrich from the live
// employer page after verifying the apply link; never invent pay or requirements.

import { detailLines, formatPay, payDisclosed, shortLocation, splitTitle } from "./card.mjs";

export const INSTAGRAM_SAVE_LINE = "Save this, and tag a pilot who should see it.";
export const DISCLAIMER =
  "We only repost publicly listed openings. Tarmac Time is not an employer or recruiter — apply through the original listing.";

const AGGREGATOR_HOSTS = [
  "flighthired.com",
  "flyhire.com",
  "bestpilotjobs.com",
  "aeroscout.aero",
  "aeroscout.com",
  "bizjetjobs.com",
];

export function applyHost(applyUrl) {
  try {
    return new URL(applyUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function isDirectApplyLink(applyUrl) {
  const url = String(applyUrl || "").trim();
  if (!/^https?:\/\//i.test(url)) return false;
  const host = applyHost(url);
  if (!host) return false;
  return !AGGREGATOR_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function instagramApplyUrl(applyUrl) {
  return String(applyUrl || "")
    .trim()
    .replace(/^https?:\/\//i, "");
}

function seatTag(job) {
  const text = `${job.seat || ""} ${job.title || ""}`.toLowerCase();
  if (/first officer|second[- ]in[- ]command|\bsic\b|\bfo\b/.test(text)) return "firstofficer";
  if (/captain|pilot in command|\bpic\b/.test(text)) return "captain";
  if (/instructor|cfi/.test(text)) return "flightinstructor";
  return "";
}

function familyTag(job) {
  const family = (job.aircraftFamilies || [])[0] || "";
  return family.replace(/-/g, "");
}

export function hashtags(job, platform) {
  const tags = ["pilotjobs"];
  const family = familyTag(job);
  if (family) tags.push(family);
  const seat = seatTag(job);
  if (seat) tags.push(seat);
  if (job.band === "low-time") tags.push("lowtimepilot");
  tags.push("businessaviation");
  if (platform === "instagram") tags.push("aviationcareers");
  tags.push("tarmactime");
  return [...new Set(tags)].map((tag) => `#${tag}`).join(" ");
}

function rolePhrase(job) {
  const { role, aircraft } = splitTitle(job);
  if (aircraft && role) return `${aircraft} ${role}`;
  return job.title || "pilot";
}

function introLine(job) {
  const location = String(job.location || shortLocation(job) || "").trim();
  const role = rolePhrase(job);
  const pay = formatPay(job);
  if (pay && location) return `✈️ ${pay} listed for a ${role} seat in ${location}.`;
  if (pay) return `✈️ ${pay} listed for a ${role} seat at ${job.employer}.`;
  if (location) return `✈️ A ${role} seat at ${job.employer} in ${location}.`;
  return `✈️ A ${role} seat at ${job.employer}.`;
}

function factBullets(job) {
  const { role, aircraft } = splitTitle(job);
  const lines = [];
  const roleBit = aircraft ? `${role}, ${aircraft}` : job.title;
  lines.push(`• ${job.employer} — ${roleBit}`);
  if (job.location) lines.push(`• ${job.location}`);
  const requirements = (job.requirements || []).map((item) => String(item).trim()).filter(Boolean);
  if (requirements.length) {
    for (const item of requirements) lines.push(`• ${item}`);
  } else if (job.hoursText) {
    lines.push(`• ${job.hoursText}`);
  }
  if (payDisclosed(job)) lines.push(`• ${job.payText}`);
  return lines;
}

function linkedinQuestion(job) {
  const { aircraft } = splitTitle(job);
  const seat = String(job.seat || "").toLowerCase();
  if (seat.includes("first") || /first officer|sic|second/i.test(job.title || "")) {
    return `Low-time pilots: is a ${aircraft || "turbine"} first officer seat on your path? Tell us in the comments.`;
  }
  if (aircraft) {
    return `Captains: what matters most when you weigh a ${aircraft} seat, the aircraft, the base, or the schedule? Tell us in the comments.`;
  }
  return "Pilots: what matters most when you weigh a seat like this? Tell us in the comments.";
}

export function instagramCaption(job) {
  if (!isDirectApplyLink(job.applyUrl)) {
    throw new Error("Instagram captions need the employer's own apply link.");
  }
  return [
    introLine(job),
    "",
    ...factBullets(job),
    "",
    `Apply: ${instagramApplyUrl(job.applyUrl)}`,
    "",
    "More verified seats every week in Tarmac Time — link in bio.",
    "",
    INSTAGRAM_SAVE_LINE,
    "",
    DISCLAIMER,
    "",
    hashtags(job, "instagram"),
    "",
  ].join("\n");
}

export function linkedinCaption(job) {
  if (!isDirectApplyLink(job.applyUrl)) {
    throw new Error("LinkedIn captions need the employer's own apply link.");
  }
  return [
    introLine(job),
    "",
    ...factBullets(job),
    "",
    `Apply: ${job.applyUrl}`,
    "",
    "More verified openings weekly at https://tarmactime.com",
    "",
    linkedinQuestion(job),
    "",
    "Know a pilot who fits? Repost this or send it their way, and follow the Tarmac Time page for new openings.",
    "",
    DISCLAIMER,
    "",
    hashtags(job, "linkedin"),
    "",
  ].join("\n");
}

export const X_LIMIT = 280;
export const X_CLOSING_LINE = "Apply via the link in our bio.";
const X_URL_LENGTH = 23;
const URL_RE = /https?:\/\/\S+/gi;
// X turns a bare domain into a link, and a post with a link costs $0.20 instead of $0.015.
const BARE_DOMAIN_RE = /\b[a-z0-9-]+\.(?:com|net|org|aero|io|co|jobs|us|edu|gov|info|biz|ai|app|careers)\b/i;

export function looksLikeLink(text) {
  return /https?:\/\//i.test(text) || BARE_DOMAIN_RE.test(text);
}

// X's weighted count: a link is 23, most Latin text and punctuation is 1, emoji and the rest are 2.
export function xLength(text) {
  const links = String(text).match(URL_RE) || [];
  const rest = String(text).replace(URL_RE, "").normalize("NFC");
  let length = links.length * X_URL_LENGTH;
  for (const char of rest) {
    const code = char.codePointAt(0);
    const single =
      code <= 4351 ||
      (code >= 8192 && code <= 8205) ||
      (code >= 8208 && code <= 8223) ||
      (code >= 8242 && code <= 8247);
    length += single ? 1 : 2;
  }
  return length;
}

export function xHashtags(job) {
  const tags = ["pilotjobs", familyTag(job), seatTag(job) || "businessaviation"].filter(Boolean);
  return [...new Set(tags)].slice(0, 3).map((tag) => `#${tag}`).join(" ");
}

// Facts that do not fit are dropped whole, never cut short, so nothing is misstated.
export function xCaption(job, { includeUrl = false } = {}) {
  if (!isDirectApplyLink(job.applyUrl)) {
    throw new Error("X captions need the employer's own apply link.");
  }
  const details = detailLines(job);
  // Least important last: these go first when the post is too long.
  const optional = [
    formatPay(job) ? String(job.payText).trim() : "",
    shortLocation(job),
    details[0] || "",
    details[1] || "",
  ].filter((line) => line && !looksLikeLink(line));
  const closing = includeUrl ? `Apply: ${job.applyUrl.trim()}` : X_CLOSING_LINE;
  // "Captain, Citation XLS" reads better turned around; any other title is used as printed.
  const role = String(job.title || "").includes(",") ? rolePhrase(job) : job.title || rolePhrase(job);
  const head = `✈️ ${role} at ${job.employer}`;
  if (looksLikeLink(head)) throw new Error("X caption headline would turn into a link.");

  for (let keep = optional.length; keep >= 0; keep -= 1) {
    const facts = optional.slice(0, keep);
    const caption = [head, ...(facts.length ? ["", ...facts] : []), "", xHashtags(job), "", closing].join("\n");
    if (xLength(caption) <= X_LIMIT) return caption;
  }
  throw new Error(`X caption for ${job.id || job.slug} does not fit in ${X_LIMIT} characters.`);
}
