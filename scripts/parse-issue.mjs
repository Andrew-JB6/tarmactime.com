// Parse Tarmac Time Beehiiv issue HTML into editorial sections and job cards.
// Fields are taken only from the published letter. Missing values stay empty.

import { escapeHtml, slugify } from "./html-utils.mjs";

const BOX = /[━─═]+/g;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}🟢🟡🔴🟠🔵⚪⚫🔥⭐🍁✈️✅⚠️🚀🎉👋👉]/gu;

const BANDS = {
  "low-time": { id: "low-time", label: "Low Time", hours: "200–1,000 hrs" },
  "middle-time": { id: "middle-time", label: "Middle Time", hours: "1,001–2,000 hrs" },
  "high-time": { id: "high-time", label: "High Time", hours: "2,001+ hrs" },
};

const AIRCRAFT_FAMILIES = [
  { slug: "king-air", name: "King Air", re: /\bking air\b|\bbe-?200\b|\bbe-?300\b|\bbe-?350\b|\bbe-?90\b|\bbe200\b|\bbe350\b/i },
  { slug: "citation", name: "Citation", re: /\bcitation\b|\bcj[1-4]\b|\b560xl\b|\bxls\+?\b|\bce-?525\b|\bce-?650\b|\bexcel\b/i },
  { slug: "challenger", name: "Challenger", re: /\bchallenger\b|\bcl-?30[05]\b|\bcl-?604\b/i },
  { slug: "gulfstream", name: "Gulfstream", re: /\bgulfstream\b|\bg-?200\b|\bg-?550\b|\bg-?600\b|\bgiv\b|\bgvii\b/i },
  { slug: "pc-12", name: "PC-12", re: /\bpc-?12\b/i },
  { slug: "pc-24", name: "PC-24", re: /\bpc-?24\b/i },
  { slug: "caravan", name: "Caravan", re: /\bcaravan\b|\bc208\b|\b208 fleet\b/i },
  { slug: "learjet", name: "Learjet", re: /\blearjet\b|\blear jet\b|\blear\s?\d{2}\b/i },
  { slug: "hawker", name: "Hawker", re: /\bhawker\b|\bhs-?125\b|\b800xp\b/i },
  { slug: "phenom", name: "Phenom", re: /\bphenom\b/i },
  { slug: "vision-jet", name: "Vision Jet", re: /\bvision jet\b|\bsf50\b/i },
  // "Falcon Field" is an airport, not a Dassault Falcon.
  { slug: "falcon", name: "Falcon", re: /\bfalcon\b(?!\s+field)/i },
  { slug: "embraer", name: "Embraer", re: /\bemb-?\d+\b|\bembraer\b|\berj-?\d+\b/i },
  // A Cherokee is a Piper, so it is not a Cessna.
  { slug: "cessna", name: "Cessna", re: /\bcessna\b|\bc-?172\b|\bc-?337\b|\bc-?414\b|\bskymaster\b/i },
  { slug: "beaver", name: "Beaver", re: /\bbeaver\b|\bdhc-?2\b/i },
  { slug: "casa", name: "CASA", re: /\bcasa\b|\bc-?212\b/i },
  { slug: "dash-8", name: "Dash 8", re: /\bdash-?8\b/i },
  { slug: "crj", name: "CRJ", re: /\bcrj-?\d{0,3}\b/i },
  { slug: "boeing", name: "Boeing", re: /\bb737\b|\bboeing\b/i },
  { slug: "sabre", name: "Sabre", re: /\bsabre\b/i },
  { slug: "global", name: "Global", re: /\bglobal\s?\d{3,4}\b|\bbombardier global\b/i },
  { slug: "hondajet", name: "HondaJet", re: /\bhonda\s?jet\b|\bha-?420\b/i },
];

const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia", ON: "Ontario",
};

const APPLY_LABEL = /^(apply|apply here|career page|apply now)$/i;
const INLINE_APPLY_LABEL = /^(view job|view posting|apply|apply here|apply now)$/i;

export function decodeEntities(value) {
  return String(value)
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

export function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLine(value) {
  return decodeEntities(String(value || ""))
    .replace(BOX, " ")
    .replace(EMOJI_RE, " ")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function htmlToLines(html) {
  let source = String(html || "");
  source = source.replace(/<!--[\s\S]*?-->/g, "");
  source = source.replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, (full, _tag, inner) => {
    const text = stripTags(inner);
    return text.includes("|") ? `\n${full}\n` : full;
  });
  source = source.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
    const label = stripTags(text) || "Link";
    return ` [[${label}|${href}]] `;
  });
  source = source.replace(/<br\s*\/?>/gi, "\n");
  source = source.replace(/<\/(p|div|li|h[1-6]|ul|ol|tr|blockquote|figure)>/gi, "\n");
  source = source.replace(/<(p|div|li|h[1-6]|ul|ol|tr|blockquote|hr)\b[^>]*>/gi, "\n");
  source = source.replace(/<[^>]+>/g, " ");
  return source
    .split(/\n+/)
    .map(cleanLine)
    .filter(Boolean);
}

function isPoweredBy(line) {
  return /powered by beehiiv/i.test(line);
}

function isFooterish(line) {
  return (
    /^see you up there/i.test(line) ||
    /^until next time/i.test(line) ||
    /^andrew @ tarmac time/i.test(line) ||
    /^on linkedin/i.test(line) ||
    /^know a pilot/i.test(line) ||
    /^forward this email/i.test(line) ||
    /^sincerely/i.test(line) ||
    /^the tarmac time team/i.test(line)
  );
}

function detectSection(line) {
  const text = line.replace(/\[\[.*?\]\]/g, "").trim();
  if (/business aviation update/i.test(text)) return { type: "news", title: "Business Aviation Update" };
  if (/beyond the cockpit/i.test(text)) return { type: "beyond", title: "Beyond the Cockpit" };
  if (/^spotlight\b/i.test(text) || /\bspotlight\b/i.test(text) && text.length < 40) {
    return { type: "spotlight", title: "Spotlight" };
  }
  if (/^low time\b/i.test(text) && text.length < 60 && !/total hours/i.test(text)) {
    return { type: "jobs", band: "low-time", title: "Low Time" };
  }
  if (/^middle time\b/i.test(text) && text.length < 60 && !/total hours/i.test(text)) {
    return { type: "jobs", band: "middle-time", title: "Middle Time" };
  }
  if (/^high time\b/i.test(text) && text.length < 60 && !/total hours/i.test(text)) {
    return { type: "jobs", band: "high-time", title: "High Time" };
  }
  // Headings used by the holiday issues, which name the bands in words.
  if (/^for those building time$/i.test(text)) return { type: "jobs", band: "low-time", title: "Low Time" };
  if (/^mid-?career$/i.test(text)) return { type: "jobs", band: "middle-time", title: "Middle Time" };
  if (/^senior seats$/i.test(text)) return { type: "jobs", band: "high-time", title: "High Time" };
  if (/how (we |i )?rank jobs|how jobs are ranked|tarmac time criteria/i.test(text)) {
    return { type: "criteria", title: "How jobs are ranked" };
  }
  return null;
}

function extractLinks(line) {
  const links = [];
  const re = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;
  let match;
  while ((match = re.exec(line))) {
    links.push({ label: match[1].trim(), href: match[2].trim() });
  }
  return links;
}

function lineText(line) {
  return line.replace(/\[\[([^\]|]+)\|[^\]]+\]\]/g, "$1").replace(/\s+/g, " ").trim();
}

function looksLikeJobTitle(line) {
  const text = lineText(line);
  if (!text || text.length > 140) return false;
  if (detectSection(text)) return false;
  if (APPLY_LABEL.test(text)) return false;
  if (/^hours:?$/i.test(text)) return false;
  if (/\|/.test(text) && !/^https?:/i.test(text)) return true;
  return false;
}

function splitTitle(raw) {
  const text = lineText(raw).replace(/\s+\|\s*$/, "").trim();
  const parts = text.split("|").map((part) => part.trim()).filter(Boolean);
  return {
    title: parts[0] || text,
    employer: parts[1] || "",
    location: parts.slice(2).join(" · "),
  };
}

// Issues since November 2026 put a whole posting on one line:
//   Title — Employer · City, ST (KXXX), 1,500 TT, $89k–$125k · View job
//   Title — Employer · City, ST. 1,500 TT, ATP. Starting base $124,000. · Apply
export function parseInlineJob(line) {
  const link = extractLinks(line).find((item) => INLINE_APPLY_LABEL.test(item.label) && /^https?:/i.test(item.href));
  if (!link) return null;
  const [heading, ...rest] = lineText(line).split(/\s+·\s+/);
  const dash = heading.lastIndexOf(" — ");
  if (dash < 1 || heading.length > 160 || !rest.length) return null;
  if (INLINE_APPLY_LABEL.test(rest[rest.length - 1])) rest.pop();
  const details = rest.join(". ").trim();
  // "City, ST (KXXX)" when there is one. Otherwise everything before the first sentence or number.
  const place =
    details.match(/^[^$]{2,60}?,\s*[A-Z]{2}\b(?:\s*\([^)]*\))?/) ||
    details.match(/^.+?(?=,\s+\$?\d|\.\s+[A-Z\d$]|\.?$)/);
  const location = place ? place[0].trim() : "";
  const items = details
    .slice(place ? place[0].length : 0)
    .split(/(?<=[a-z0-9)]|[A-Z]{2})\.\s+(?=[A-Z0-9$])/)
    .map((item) => item.replace(/^[\s,.;]+|[\s,.;]+$/g, ""))
    .filter((item) => item && !/^pay not listed$/i.test(item));
  const requirements = [];
  let payLine = "";
  for (const sentence of items) {
    for (const item of sentence.split(/,\s+/)) {
      if (!item || /^aircraft$/i.test(item)) continue;
      if (/\$\s*\d/.test(item)) payLine = payLine || item;
      else requirements.push(item.replace(/^and\s+/i, ""));
    }
  }
  return {
    title: heading.slice(0, dash).trim(),
    employer: heading.slice(dash + 3).trim(),
    location,
    requirements,
    payLine: payLine
      .replace(/\$\s*(\d+)k\b/gi, "$$$1,000")
      .replace(/\/\s*hr\b|\ban hour\b/gi, "/hour"),
    applyUrl: stripUtm(link.href),
  };
}

// "1,500 TT" and "700–1,100 TT". The lower figure is the minimum.
function parseTotalTime(text) {
  const match = text.match(/\b(\d[\d,]*)(?:\s*[–-]\s*\d[\d,]*)?\+?\s*TT\b/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

// A stated range such as "1,500 - 3,500 hrs" is banded by the lower figure.
function parseHourRangeMin(text) {
  const match = String(text || "").match(
    /\b(\d[\d,]*)\s*[–-]\s*(\d[\d,]*)\s*\+?\s*(?:TT|hrs|hours|total(?:\s+flight)?\s+time)\b/i
  ) || String(text || "").match(/(?:total|minimum|min(?:imum)?)\s*:?\s*(\d[\d,]*)\s*[–-]\s*(\d[\d,]*)/i);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

export function bandForHours(hours) {
  if (hours == null) return "";
  if (hours <= 1000) return "low-time";
  return hours <= 2000 ? "middle-time" : "high-time";
}

function looksLikePlace(text) {
  if (!text || text.length > 80) return false;
  if (/\|/.test(text)) return false;
  if (/^(total|pic|multi|cfi|atp|hours|salary|pay|full time|part time)/i.test(text)) return false;
  return /,\s*[A-Z]{2}\b/.test(text) || /\b[A-Z]{2}\b/.test(text) || /airport|field|islands|canada|northwest/i.test(text);
}

function parseHours(text) {
  const rangeMin = parseHourRangeMin(text);
  if (rangeMin != null) return rangeMin;
  const total = text.match(/(?:total|minimum|as little as|min(?:imum)?)\s*:?\s*([\d,]+)\s*(?:\+|–|-)?\s*(?:hrs|hours)?/i);
  if (total) return Number(total[1].replace(/,/g, ""));
  const hrs = text.match(/\b([\d,]+)\s*(?:\+|–|-)?\s*(?:hrs|hours)\b/i);
  if (hrs && /total|minimum|as little as|flight hours|total time/i.test(text)) {
    return Number(hrs[1].replace(/,/g, ""));
  }
  // "2,000+ total time" and "need 2,000+ total time", with the hours word left off.
  const totalTime = text.match(/\b([\d,]+)\s*\+?\s*total(?:\s+flight)?\s+time\b/i);
  if (totalTime) return Number(totalTime[1].replace(/,/g, ""));
  return parseTotalTime(text);
}

function hoursTextFrom(text) {
  const tt = text.match(/\b\d[\d,]*(?:\s*[–-]\s*\d[\d,]*)?\+?\s*TT\b/);
  if (tt) return tt[0];
  const labeled = text.match(/\b(?:total|minimum|as little as|min(?:imum)?)\s*:?\s*[\d,]+\s*(?:\+|–|-)?\s*(?:hrs|hours)?/i);
  if (labeled) return labeled[0].replace(/\s+/g, " ").trim();
  const totalTime = text.match(/\b[\d,]+\s*\+?\s*total(?:\s+flight)?\s+time\b/i);
  return totalTime ? totalTime[0].replace(/\s+/g, " ").trim() : "";
}

function withBand(job) {
  const blob = [job.hoursText, ...(job.requirements || []), job.notes || ""].join(" · ");
  const hours = job.minHours != null ? job.minHours : parseHours(blob);
  // Stated minimum hours decide the band. A newsletter heading is used only when hours are missing.
  const band = bandForHours(hours) || job.band || "";
  return {
    ...job,
    minHours: job.minHours != null ? job.minHours : hours,
    hoursText: job.hoursText || hoursTextFrom(blob),
    band,
    bandLabel: band ? BANDS[band].label : "",
  };
}

function parsePay(text) {
  const bonusOnly = /sign-on|retention bonus/i.test(text) && !/salary|pay:|per year|\/year|\/hour|flight hour/i.test(text);
  const range = text.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(?:–|-|to)\s*\$?\s*([\d,]+(?:\.\d+)?)/i);
  const single = text.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  if (!range && !single) return { payText: "", payMin: null, payMax: null, payUnit: "" };
  const amount = (range ? range[0] : single[0]).replace(/\s+/g, " ");
  if (bonusOnly) {
    return { payText: amount + " sign-on/retention bonus", payMin: null, payMax: null, payUnit: "bonus" };
  }
  const unit = /\/\s*hour|per hour|flight hour/i.test(text)
    ? "hour"
    : /year|salary|annual/i.test(text) || Number((range || single)[1].replace(/,/g, "")) >= 1000
      ? "year"
      : "";
  const min = Number((range ? range[1] : single[1]).replace(/,/g, ""));
  const max = range ? Number(range[2].replace(/,/g, "")) : min;
  const unambiguous = /salary|pay:|pay |anticipated|yearly|per year|\/year|\/hour|per hour|flight hour|minimum base salary/i.test(text);
  if (!unambiguous) return { payText: "", payMin: null, payMax: null, payUnit: "" };
  const suffix = unit === "hour" ? "/hour" : unit === "year" ? "/year" : "";
  return {
    payText: amount + suffix,
    payMin: Number.isFinite(min) ? min : null,
    payMax: Number.isFinite(max) ? max : null,
    payUnit: unit,
  };
}

function parseRotation(text) {
  const match = text.match(/\b(\d+\s*(?:days?\s*)?on\s*\/\s*\d+\s*(?:days?\s*)?off|\d+-weeks?-on\/\d+-weeks?-off|\d+\s*on\/\s*\d+\s*off)\b/i);
  return match ? match[1].replace(/\s+/g, " ") : "";
}

// A Part number counts only when the letter describes the operation. A pilot
// requirement such as "PIC (Part 121 or 135)" or "Part 135 experience" does not.
function parseOperation(text) {
  const kept = [];
  const re = /\bpart\s*(91k|91|121|135|61)\b/gi;
  let match;
  while ((match = re.exec(text))) {
    const before = text.slice(Math.max(0, match.index - 28), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 28);
    if (/\b(?:pic|experience|time)\b[^.]{0,18}$/i.test(before)) continue;
    if (/^\s*(?:or\s+(?:part\s*)?\d+\s*)?(?:experience|pic|time|current|checkride|minimums)\b/i.test(after)) continue;
    if (/^\s*or\s+(?:part\s*)?\d+/i.test(after) && /\bpic\b/i.test(before)) continue;
    kept.push(match[1].toUpperCase());
  }
  for (const part of ["91K", "135", "91", "121", "61"]) {
    if (kept.includes(part)) return `Part ${part}`;
  }
  return "";
}

function parseSeat(title) {
  if (/\bchief pilot\b/i.test(title)) return "Chief Pilot";
  const captain = /\bcaptain\b|\bpic\b|\bpilot[- ]in[- ]command\b/i.test(title);
  const firstOfficer = /\bfirst officer\b|\bfo\b|\bsic\b|\bsecond[- ]in[- ]command\b|\bco-?pilot\b/i.test(title);
  // A title that names both seats does not say which one this card is.
  if (captain && firstOfficer) return "";
  if (captain) return "Captain";
  if (firstOfficer) return "First Officer";
  if (/\bcfi\b|\bcfii\b|\binstructor\b/i.test(title)) return "Instructor";
  if (/\bcontract\b/i.test(title)) return "Contract";
  return "";
}

// Same employer, printed under two names. The letters do not contradict a merge:
// both Revolution lines are the same ADP job, and neither Priester line says the
// companies are unrelated. The canonical name is the one the newer letter uses,
// or the shorter name when both are current.
const EMPLOYER_ALIASES = new Map([
  ["revolution flight llc", "Revolution Geosystems"],
  ["george j. priester aviation", "Priester Aviation"],
]);

export function canonicalEmployer(name) {
  const listed = String(name || "").replace(/\s+/g, " ").trim();
  return EMPLOYER_ALIASES.get(listed.toLowerCase()) || listed;
}

function parseAircraft(text) {
  const families = [];
  for (const family of AIRCRAFT_FAMILIES) {
    if (family.re.test(text)) families.push({ slug: family.slug, name: family.name });
  }
  return families;
}

function parseLocation(location, blob) {
  const source = `${location} ${blob}`;
  const icao = source.match(/\b(K[A-Z]{3})\b/);
  const stateMatch = source.match(/,\s*([A-Z]{2})\b/);
  const state = stateMatch ? stateMatch[1] : "";
  return {
    location: location || "",
    state: STATE_NAMES[state] ? state : "",
    icao: icao ? icao[1] : "",
  };
}

function certsFrom(requirements) {
  return requirements.filter((item) => /\b(ATP|CFI|CFII|MEI|type rating|commercial|instrument|medical|certificate|rating)\b/i.test(item));
}

function stripUtm(href) {
  try {
    const url = new URL(href, "https://tarmactime.com");
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((key) => url.searchParams.delete(key));
    return url.toString();
  } catch {
    return href;
  }
}

function jobSlug(job, used) {
  let base = slugify(`${job.title}-${job.employer || "listing"}`) || "job";
  let slug = base;
  let n = 2;
  while (used.has(slug)) slug = `${base}-${n++}`;
  used.add(slug);
  return slug;
}

export function parseIssueHtml(html, post = {}) {
  const lines = htmlToLines(html).filter((line) => !isPoweredBy(line));
  const sections = [];
  let current = { type: "intro", title: "", band: "", lines: [], jobs: [] };
  const jobs = [];
  const usedSlugs = new Set();

  function pushSection() {
    if (current.lines.length || current.jobs.length || current.type !== "intro") sections.push(current);
  }

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const text = lineText(raw);
    if (isFooterish(text) || isPoweredBy(raw)) {
      i += 1;
      continue;
    }
    const section = detectSection(text);
    if (section && (section.type !== "jobs" || text.length < 90)) {
      pushSection();
      current = { type: section.type, title: section.title, band: section.band || "", lines: [], jobs: [] };
      i += 1;
      continue;
    }

    // Beyond the Cockpit and the news section are not pilot jobs.
    const inline = ["jobs", "intro"].includes(current.type) ? parseInlineJob(raw) : null;
    if (inline) {
      const { title, employer, location, requirements, payLine, applyUrl } = inline;
      const blob = [title, location, ...requirements].join(" · ");
      const loc = parseLocation(location, "");
      const pay = parsePay(payLine ? `Salary: ${payLine}` : "");
      const aircraft = parseAircraft(blob);
      const minHours = parseHourRangeMin(blob) ?? parseTotalTime(requirements.join(" · ")) ?? parseHours(blob);
      const band = bandForHours(minHours) || current.band;
      const job = {
        title,
        employer,
        location: loc.location,
        state: loc.state,
        icao: loc.icao,
        band,
        bandLabel: band ? BANDS[band].label : "",
        operation: parseOperation(blob),
        aircraftFamilies: aircraft.map((item) => item.slug),
        aircraftNames: aircraft.map((item) => item.name),
        aircraftModel: aircraft[0] ? aircraft[0].name : "",
        seat: parseSeat(title),
        rotation: parseRotation(blob),
        minHours,
        hoursText: requirements.find((item) => /\bTT\b/.test(item)) || hoursTextFrom(blob),
        requirements,
        certs: certsFrom(requirements),
        notes: "",
        ...pay,
        applyUrl,
        applyLabel: "Sourced",
        issueId: post.id || "",
        issueSlug: post.slug || "",
        issueTitle: post.title || "",
        issueDate: post.publish_date || "",
      };
      job.slug = jobSlug(job, usedSlugs);
      job.id = job.slug;
      current.jobs.push(job);
      jobs.push(job);
      i += 1;
      continue;
    }

    if ((current.type === "jobs" || current.band) && looksLikeJobTitle(raw)) {
      const parsedTitle = splitTitle(raw);
      let employer = parsedTitle.employer;
      let location = parsedTitle.location;
      const requirements = [];
      const notes = [];
      let applyUrl = "";
      let applyLabel = "Sourced";
      i += 1;
      if (!employer && i < lines.length && !looksLikeJobTitle(lines[i]) && !detectSection(lineText(lines[i]))) {
        const next = lineText(lines[i]);
        if (next && !APPLY_LABEL.test(next) && extractLinks(lines[i]).length === 0) {
          employer = next;
          i += 1;
        }
      }
      if (!location && i < lines.length && looksLikePlace(lineText(lines[i]))) {
        location = lineText(lines[i]);
        i += 1;
      }
      while (i < lines.length) {
        const look = lines[i];
        const lookText = lineText(look);
        if (detectSection(lookText) || looksLikeJobTitle(look) || isFooterish(lookText)) break;
        const links = extractLinks(look);
        const apply = links.find((link) => APPLY_LABEL.test(link.label) || /apply|career/i.test(link.label));
        if (apply) {
          applyUrl = stripUtm(apply.href);
          applyLabel = "Sourced";
          const leftover = lookText.replace(apply.label, "").replace(/👉/g, "").trim();
          if (leftover) notes.push(leftover);
          i += 1;
          break;
        }
        if (/^hours:?$/i.test(lookText)) {
          i += 1;
          continue;
        }
        if (lookText) {
          if (/^(total|pic|multi|cfi|atp|turbine|instrument|night|xc|cross|hours)/i.test(lookText) || lookText.length < 120) {
            requirements.push(lookText);
          } else {
            notes.push(lookText);
          }
        }
        i += 1;
      }
      const blob = [parsedTitle.title, employer, location, ...requirements, ...notes].join(" · ");
      const loc = parseLocation(location, blob);
      const pay = parsePay(blob);
      const aircraft = parseAircraft(blob);
      const minHours = parseHours(blob);
      const band = bandForHours(minHours) || current.band;
      const job = {
        title: parsedTitle.title,
        employer: employer || "Not listed",
        location: loc.location || "",
        state: loc.state,
        icao: loc.icao,
        band,
        bandLabel: band ? BANDS[band].label : "",
        operation: parseOperation(blob),
        aircraftFamilies: aircraft.map((item) => item.slug),
        aircraftNames: aircraft.map((item) => item.name),
        aircraftModel: aircraft[0] ? aircraft[0].name : "",
        seat: parseSeat(parsedTitle.title),
        rotation: parseRotation(blob),
        minHours,
        hoursText: requirements.find((item) => /total|hours|hrs/i.test(item)) || hoursTextFrom(blob),
        requirements,
        certs: certsFrom(requirements.concat(notes)),
        notes: notes.join(" "),
        payText: pay.payText,
        payMin: pay.payMin,
        payMax: pay.payMax,
        payUnit: pay.payUnit,
        applyUrl,
        applyLabel,
        issueId: post.id || "",
        issueSlug: post.slug || "",
        issueTitle: post.title || "",
        issueDate: post.publish_date || "",
      };
      job.slug = jobSlug(job, usedSlugs);
      job.id = job.slug;
      current.jobs.push(job);
      jobs.push(job);
      continue;
    }

    current.lines.push(raw);
    i += 1;
  }
  pushSection();
  return { sections, jobs, lines };
}

function renderLinks(line, publicSlugs) {
  return escapeHtml(line).replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_, label, href) => {
    const safe = href.replace(/&amp;/g, "&");
    const external = /^https?:/i.test(safe);
    const rel = external ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${escapeHtml(safe)}"${rel}>${escapeHtml(label)}</a>`;
  });
}

// The one card for the homepage and every landing page. card() in jobs.js draws the same fields.
// A field the employer did not give is left out, with no filler in its place.
function cardSearchText(job) {
  return [
    job.title,
    job.employer,
    job.location,
    job.state,
    job.icao,
    job.aircraftModel,
    (job.aircraftNames || []).join(" "),
    job.seat,
    job.operation,
    job.bandLabel,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function jobPagePath(job) {
  return job && job.slug ? `/jobs/${job.slug}/` : "";
}

export function renderJobCard(job, { reveal = false } = {}) {
  const location = job.location || "";
  const icao = job.icao && !location.includes(job.icao) ? job.icao : "";
  const loc = [location, icao].filter(Boolean).join(" · ");
  const disclosed = Boolean(job.payText) && job.payUnit !== "bonus";
  const page = jobPagePath(job);
  const title = page
    ? `<a class="job-title-link" href="${escapeHtml(page)}">${escapeHtml(job.title)}</a>`
    : escapeHtml(job.title);
  const apply = job.applyUrl
    ? `<a class="btn btn-gold home-job-apply" href="${escapeHtml(job.applyUrl)}" target="_blank" rel="noopener noreferrer">Sourced</a>`
    : `<span class="muted">Apply link not listed</span>`;
  const attrs = [
    `data-job="${escapeHtml(job.slug || "")}"`,
    `data-band="${escapeHtml(job.band || "")}"`,
    `data-op="${escapeHtml(job.operation || "")}"`,
    `data-aircraft="${escapeHtml((job.aircraftFamilies || []).join(" "))}"`,
    `data-seat="${escapeHtml(job.seat || "")}"`,
    `data-state="${escapeHtml(job.state || "")}"`,
    `data-pay="${disclosed ? "1" : "0"}"`,
    `data-search="${escapeHtml(cardSearchText(job))}"`,
  ].join(" ");
  const lines = [
    `<article class="job-card home-job-card${reveal ? " reveal" : ""}" ${attrs}>`,
    `            <div class="job-card-top">`,
    `              <p class="job-employer">${escapeHtml(job.employer)}</p>`,
    `              <h3 class="job-title">${title}</h3>`,
    `            </div>`,
  ];
  if (loc) lines.push(`            <p class="job-meta">${escapeHtml(loc)}</p>`);
  if (job.bandLabel) lines.push(`            <p class="home-job-band">${escapeHtml(job.bandLabel)}</p>`);
  lines.push(`            <div class="home-job-footer">`);
  if (disclosed) lines.push(`              <p class="home-job-pay is-disclosed">${escapeHtml(job.payText)}</p>`);
  lines.push(`              ${apply}`);
  lines.push(`            </div>`);
  lines.push(`          </article>`);
  return lines.join("\n");
}

export function renderParsedIssue(parsed, post, options = {}) {
  const dateLabel = options.dateLabel || "";
  const publicSlugs = options.publicSlugs || new Set();
  const parts = [];
  for (const section of parsed.sections) {
    if (section.type === "intro") {
      const copy = section.lines
        .filter((line) => !detectSection(lineText(line)))
        .map((line) => `<p>${renderLinks(line, publicSlugs)}</p>`)
        .join("\n");
      if (copy) parts.push(`<div class="issue-intro">${copy}</div>`);
      continue;
    }
    if (section.type === "criteria") {
      const copy = section.lines.map((line) => `<p>${renderLinks(line, publicSlugs)}</p>`).join("\n");
      parts.push(`<section class="issue-section"><h2>How jobs are ranked</h2>${copy}<p><a href="/criteria/">Read the Tarmac Time criteria</a></p></section>`);
      continue;
    }
    if (section.type === "jobs") {
      if (!section.jobs.length) continue;
      const band = BANDS[section.band] || { label: section.title, hours: "" };
      const cards = section.jobs.map((job) => renderJobCard(job)).join("\n");
      parts.push(`<section class="issue-section" id="${escapeHtml(section.band || "jobs")}">
        <h2>${escapeHtml(band.label)}${band.hours ? ` <span>${escapeHtml(band.hours)}</span>` : ""}</h2>
        <div class="job-grid">${cards}</div>
      </section>`);
      continue;
    }
    if (section.type === "spotlight" || section.type === "news" || section.type === "beyond") {
      const copy = section.lines.map((line) => `<p>${renderLinks(line, publicSlugs)}</p>`).join("\n");
      parts.push(`<section class="issue-section issue-${section.type}"><h2>${escapeHtml(section.title)}</h2>${copy}</section>`);
      continue;
    }
    const copy = section.lines.map((line) => `<p>${renderLinks(line, publicSlugs)}</p>`).join("\n");
    if (copy) parts.push(`<section class="issue-section">${copy}</section>`);
  }
  return parts.join("\n");
}

function mergeJob(primary, secondary) {
  const merged = { ...primary };
  for (const key of [
    "location", "state", "icao", "operation", "rotation", "hoursText", "notes",
    "payText", "payUnit", "seat", "aircraftModel", "band", "bandLabel", "feed", "feedSeen",
  ]) {
    if (!merged[key] && secondary[key]) merged[key] = secondary[key];
  }
  if (merged.minHours == null && secondary.minHours != null) merged.minHours = secondary.minHours;
  if (merged.payMin == null && secondary.payMin != null) merged.payMin = secondary.payMin;
  if (merged.payMax == null && secondary.payMax != null) merged.payMax = secondary.payMax;
  if ((!merged.requirements || !merged.requirements.length) && secondary.requirements) {
    merged.requirements = secondary.requirements;
  }
  if ((!merged.certs || !merged.certs.length) && secondary.certs) merged.certs = secondary.certs;
  if ((!merged.aircraftFamilies || !merged.aircraftFamilies.length) && secondary.aircraftFamilies) {
    merged.aircraftFamilies = secondary.aircraftFamilies;
    merged.aircraftNames = secondary.aircraftNames;
  }
  return merged;
}

// Paylocity prints one posting under several addresses; the number identifies it.
export function postingKey(applyUrl) {
  const paylocity = String(applyUrl || "").match(/recruiting\.paylocity\.com\/recruiting\/jobs\/details\/(\d+)/i);
  return paylocity ? `paylocity:${paylocity[1]}` : applyUrl || "";
}

function listingNumber(applyUrl) {
  // A path segment that is only a number is the posting. A Paycom portal code also holds long runs of digits.
  const own = String(applyUrl || "").split(/[?#]/)[0].match(/\/\d{5,}(?=\/|$)/g);
  if (own) return own[own.length - 1].slice(1);
  // ADP's cid and ccId name the employer's career center, not the posting.
  const ids = String(applyUrl || "").replace(/\b(?:cid|ccId)=[^&#]*/g, "").match(/\d{5,}/g) || [];
  return ids.sort((a, b) => b.length - a.length)[0] || "";
}

// One entry of data/sourced-jobs.json, in the same shape as a job read from an issue.
export function sourcedJob(entry) {
  const requirements = [entry.hoursText, ...(entry.requirements || [])].filter(Boolean);
  const loc = parseLocation(entry.location || "", "");
  const aircraft = parseAircraft(entry.title);
  const band = bandForHours(entry.minHours ?? null);
  const money = (value) => `$${value.toLocaleString("en-US")}`;
  const paid = entry.payMin != null;
  const payMax = entry.payMax ?? entry.payMin;
  return {
    title: entry.title,
    employer: entry.employer,
    location: loc.location,
    state: entry.state || loc.state,
    icao: loc.icao,
    band,
    bandLabel: band ? BANDS[band].label : "",
    operation: entry.operation || "",
    aircraftFamilies: aircraft.map((item) => item.slug),
    aircraftNames: aircraft.map((item) => item.name),
    aircraftModel: aircraft[0] ? aircraft[0].name : "",
    seat: parseSeat(entry.title),
    rotation: "",
    minHours: entry.minHours ?? null,
    hoursText: entry.hoursText || "",
    requirements,
    certs: certsFrom(requirements),
    notes: "",
    payText: paid ? `${payMax > entry.payMin ? `${money(entry.payMin)}–${money(payMax)}` : money(entry.payMin)}/year` : "",
    payMin: paid ? entry.payMin : null,
    payMax: paid ? payMax : null,
    payUnit: paid ? "year" : "",
    applyUrl: stripUtm(entry.applyUrl),
    applyLabel: "Sourced",
    issueId: "sourced",
    issueSlug: "",
    issueTitle: "",
    issueDate: entry.added,
    postedDate: entry.posted || "",
    slug: entry.slug,
    id: entry.slug,
  };
}

export function uniqueJobs(jobs) {
  const seen = new Map();
  // A later issue may reword a title ("Citation XLS SIC", "Second-in-Command, Citation XLS+").
  // The same link, seat, and aircraft in two different issues is one posting.
  const reworded = new Map();
  // An employer feed's address is one posting, however another source words its title.
  const fed = new Map();
  for (const job of jobs) {
    const url = postingKey(job.applyUrl);
    let key = url + "|" + job.title.toLowerCase() + "|" + canonicalEmployer(job.employer).toLowerCase();
    const families = (job.aircraftFamilies || []).join(",");
    const employer = canonicalEmployer(job.employer).toLowerCase();
    const loose = url && job.seat && families ? `${url}|${job.seat}|${families}` : "";
    const numbered = listingNumber(job.applyUrl) && job.seat ? `id:${listingNumber(job.applyUrl)}|${employer}|${job.seat}` : "";
    if (!seen.has(key)) {
      const known = (loose && reworded.get(loose)) || (numbered && reworded.get(numbered));
      if (known && known.issueId !== job.issueId) key = known.key;
      else {
        if (loose && !reworded.has(loose)) reworded.set(loose, { key, issueId: job.issueId });
        if (numbered && !reworded.has(numbered)) reworded.set(numbered, { key, issueId: job.issueId });
      }
    }
    const feedMatch = !seen.has(key) && url ? fed.get(url) : null;
    if (feedMatch && !job.feed && (!job.seat || !feedMatch.seat || job.seat === feedMatch.seat)) key = feedMatch.key;
    if (job.feed && url && !fed.has(url)) fed.set(url, { key, seat: job.seat });
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, { ...job, alsoListedIn: [] });
      continue;
    }
    const newer = Date.parse(job.issueDate) >= Date.parse(prev.issueDate) ? job : prev;
    const older = newer === job ? prev : job;
    const also = [
      ...(prev.alsoListedIn || []),
      { slug: older.issueSlug, date: older.issueDate, title: older.issueTitle },
    ];
    const merged = { ...mergeJob(newer, older), alsoListedIn: also, slug: prev.slug, id: prev.id };
    const printed = [...new Set([...(prev.employerListedAs || [prev.employer]), newer.employer, older.employer].filter(Boolean))];
    if (printed.some((name) => name !== canonicalEmployer(name))) merged.employerListedAs = printed;
    seen.set(key, merged);
  }
  return [...seen.values()]
    .map((job) => {
      const employer = canonicalEmployer(job.employer);
      const named = employer === job.employer && !job.employerListedAs
        ? job
        : { ...job, employer, employerListedAs: (job.employerListedAs || [job.employer]).filter((name) => name !== employer) };
      return withBand(named);
    })
    .sort((a, b) => Date.parse(b.issueDate) - Date.parse(a.issueDate));
}

export { AIRCRAFT_FAMILIES, BANDS, STATE_NAMES };
