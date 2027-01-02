// Public ATS APIs and definitive page signals used by the daily link checker.
// A result is reliable only when the ATS itself says the posting is open or gone.
import { classifyPaycomDetail, paycomDetail, paycomPosting, paycomSession } from "./job-fetchers.mjs";

function mentionsTitle(text, title) {
  const page = ` ${String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const words = [...new Set(String(title).toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" "))].filter(
    (word) => word.length > 1 && !["the", "and", "in", "of", "for", "to", "time"].includes(word)
  );
  const hits = words.filter((word) => page.includes(` ${word} `)).length;
  return words.length > 0 && hits / words.length >= 0.6;
}

function postingId(applyUrl) {
  const ids = String(applyUrl).match(/\d{4,}/g) || [];
  return ids.sort((a, b) => b.length - a.length)[0] || "";
}

const TIMEOUT = 20000;
const HEADERS = {
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent": "Mozilla/5.0 (compatible; JobLinkCheck/1.0)",
};

const adpLists = new WeakMap();

async function request(fetchImpl, url, { accept, method, body, headers } = {}) {
  const response = await fetchImpl(url, {
    method: method || (body ? "POST" : "GET"),
    redirect: "follow",
    headers: {
      ...HEADERS,
      Accept: accept || "text/html,application/xhtml+xml,*/*;q=0.8",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const text = await response.text();
  return { status: response.status, url: response.url || url, body: text, ok: response.ok };
}

function verdict(result, method, reliable = result !== "unknown") {
  return { result, method, reliable: reliable && result !== "unknown" };
}

function json(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export function workdayTarget(applyUrl) {
  const url = new URL(applyUrl);
  const tenant = url.hostname.match(/^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/);
  const parts = url.pathname.split("/").filter(Boolean);
  if (tenant && /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] || "")) parts.shift();
  if (tenant && parts.length >= 3 && /^(details|job)$/.test(parts[1])) {
    return `${url.origin}/wday/cxs/${tenant[1]}/${parts[0]}/job/${parts.slice(2).join("/")}`;
  }
  return "";
}

export function greenhousePosting(applyUrl) {
  try {
    const url = new URL(applyUrl);
    const hosted = url.pathname.match(/\/([^/]+)\/jobs\/(\d+)/);
    if (/greenhouse\.io$/i.test(url.hostname) && hosted) return { board: hosted[1], id: hosted[2] };
    const id = url.searchParams.get("gh_jid");
    if (id && /nicholasair\.com$/i.test(url.hostname)) return { board: "nicholas-air-flight-crew", id };
    return null;
  } catch {
    return null;
  }
}

export function leverPosting(applyUrl) {
  const match = String(applyUrl).match(/jobs\.lever\.co\/([^/]+)\/([0-9a-f-]{36})/i);
  return match ? { board: match[1], id: match[2] } : null;
}

export function ripplingPosting(applyUrl) {
  const match = String(applyUrl).match(/ats\.rippling\.com\/([^/]+)\/jobs\/([0-9a-f-]{36})/i);
  return match ? { board: match[1], id: match[2] } : null;
}

export function bambooPosting(applyUrl) {
  const match = String(applyUrl).match(/https?:\/\/([^.]+)\.bamboohr\.com\/careers\/(\d+)/i);
  return match ? { board: match[1], id: match[2] } : null;
}

export function smartPosting(applyUrl) {
  const match = String(applyUrl).match(/jobs\.smartrecruiters\.com\/([^/]+)\/(\d+)/i);
  return match ? { board: match[1], id: match[2] } : null;
}

export function paylocityId(applyUrl) {
  const match = String(applyUrl).match(/recruiting\.paylocity\.com\/Recruiting\/Jobs\/Details\/(\d+)/i);
  return match ? match[1] : "";
}

export function adpPosting(applyUrl) {
  try {
    const url = new URL(applyUrl);
    if (!url.hostname.endsWith("adp.com")) return null;
    const cid = url.searchParams.get("cid");
    const jobId = url.searchParams.get("jobId");
    if (!cid || !jobId) return null;
    return { cid, ccId: url.searchParams.get("ccId") || "19000101_000001", jobId };
  } catch {
    return null;
  }
}

export function applytojobPosting(applyUrl) {
  const match = String(applyUrl).match(/https?:\/\/([^.]+)\.applytojob\.com\/apply\/([A-Za-z0-9]+)/i);
  return match ? { board: match[1], id: match[2] } : null;
}

export function ukgPosting(applyUrl) {
  try {
    const url = new URL(applyUrl);
    if (!/ultipro\.com$|ukg\.net$/i.test(url.hostname)) return null;
    const opportunityId = url.searchParams.get("opportunityId");
    return opportunityId ? { url: applyUrl, opportunityId } : null;
  } catch {
    return null;
  }
}

export function successFactorsPosting(applyUrl) {
  try {
    const url = new URL(applyUrl);
    return /\/job\//i.test(url.pathname) && /\d{6,}/.test(url.pathname) ? applyUrl : "";
  } catch {
    return "";
  }
}

async function checkWorkday(job, fetchImpl) {
  const target = workdayTarget(job.applyUrl);
  if (!target) return null;
  const res = await request(fetchImpl, target, { accept: "application/json" });
  if (res.status === 404 || res.status === 410) return verdict("closed", "workday-cxs");
  if (res.status === 403 || res.status === 429 || res.status >= 500) return verdict("unknown", "workday-cxs", false);
  const info = json(res.body)?.jobPostingInfo;
  if (res.status === 200 && info?.title) return verdict("open", "workday-cxs");
  return verdict("unknown", "workday-cxs", false);
}

async function checkGreenhouse(job, fetchImpl) {
  const posting = greenhousePosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(fetchImpl, `https://boards-api.greenhouse.io/v1/boards/${posting.board}/jobs/${posting.id}`, {
    accept: "application/json",
  });
  if (res.status === 404 || res.status === 410) return verdict("closed", "greenhouse-api");
  if (res.status !== 200) return verdict("unknown", "greenhouse-api", false);
  const data = json(res.body);
  return data?.id ? verdict("open", "greenhouse-api") : verdict("unknown", "greenhouse-api", false);
}

async function checkLever(job, fetchImpl) {
  const posting = leverPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(fetchImpl, `https://api.lever.co/v0/postings/${posting.board}/${posting.id}`, {
    accept: "application/json",
  });
  if (res.status === 404 || res.status === 410) return verdict("closed", "lever-api");
  if (res.status !== 200) return verdict("unknown", "lever-api", false);
  const data = json(res.body);
  return data?.id || data?.text ? verdict("open", "lever-api") : verdict("unknown", "lever-api", false);
}

async function checkRippling(job, fetchImpl) {
  const posting = ripplingPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(
    fetchImpl,
    `https://api.rippling.com/platform/api/ats/v1/board/${posting.board}/jobs/${posting.id}`,
    { accept: "application/json" }
  );
  if (res.status === 404 || res.status === 410) return verdict("closed", "rippling-api");
  if (res.status !== 200) return verdict("unknown", "rippling-api", false);
  const data = json(res.body);
  return data?.uuid || data?.name ? verdict("open", "rippling-api") : verdict("unknown", "rippling-api", false);
}

async function checkBamboo(job, fetchImpl) {
  const posting = bambooPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(fetchImpl, `https://${posting.board}.bamboohr.com/careers/${posting.id}/detail`, {
    accept: "application/json",
  });
  if (res.status === 404 || res.status === 410) return verdict("closed", "bamboohr-api");
  if (res.status !== 200) return verdict("unknown", "bamboohr-api", false);
  const opening = json(res.body)?.result?.jobOpening;
  if (!opening) return verdict("closed", "bamboohr-api");
  if (/closed|filled|on hold/i.test(String(opening.jobOpeningStatus || ""))) return verdict("closed", "bamboohr-api");
  return verdict("open", "bamboohr-api");
}

async function checkSmart(job, fetchImpl) {
  const posting = smartPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(
    fetchImpl,
    `https://api.smartrecruiters.com/v1/companies/${posting.board}/postings/${posting.id}`,
    { accept: "application/json" }
  );
  if (res.status === 404 || res.status === 410) return verdict("closed", "smartrecruiters-api");
  if (res.status !== 200) return verdict("unknown", "smartrecruiters-api", false);
  return json(res.body)?.id ? verdict("open", "smartrecruiters-api") : verdict("unknown", "smartrecruiters-api", false);
}

async function checkPaylocity(job, fetchImpl) {
  const id = paylocityId(job.applyUrl);
  if (!id) return null;
  const res = await request(fetchImpl, `https://recruiting.paylocity.com/Recruiting/Jobs/Details/${id}`);
  if (res.status === 404 || res.status === 410) return verdict("closed", "paylocity-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "paylocity-page", false);
  if (/JobNotFound/i.test(res.url) || /job not found|no longer available/i.test(res.body)) {
    return verdict("closed", "paylocity-page");
  }
  if (res.status === 200 && res.body.includes(id) && (mentionsTitle(res.body, job.title) || /job-preview-details|JobTitle/i.test(res.body))) {
    return verdict("open", "paylocity-page");
  }
  return verdict("unknown", "paylocity-page", false);
}

async function adpList(posting, fetchImpl) {
  let byFetch = adpLists.get(fetchImpl);
  if (!byFetch) {
    byFetch = new Map();
    adpLists.set(fetchImpl, byFetch);
  }
  const key = `${posting.cid}|${posting.ccId}`;
  if (!byFetch.has(key)) {
    byFetch.set(
      key,
      (async () => {
        const rows = [];
        for (let skip = 0; skip < 400; skip += 20) {
          const url = `https://workforcenow.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions?cid=${posting.cid}&ccId=${posting.ccId}&lang=en_US&locale=en_US&$top=20&$skip=${skip}`;
          const res = await request(fetchImpl, url, { accept: "application/json" });
          if (res.status === 403 || res.status === 429) return { status: res.status, rows: null };
          if (res.status !== 200) return { status: res.status, rows: null };
          const data = json(res.body);
          const page = data?.jobRequisitions;
          if (!Array.isArray(page)) return { status: res.status, rows: null };
          rows.push(...page);
          if (!page.length || rows.length >= (data.meta?.totalNumber || 0)) break;
        }
        return { status: 200, rows };
      })()
    );
  }
  return byFetch.get(key);
}

function adpIds(row) {
  const external = row.customFieldGroup?.stringFields?.find((field) => field.nameCode?.codeValue === "ExternalJobID")?.stringValue;
  return [row.itemID, external].filter(Boolean).map(String);
}

async function checkAdp(job, fetchImpl) {
  const posting = adpPosting(job.applyUrl);
  if (!posting) return null;
  const list = await adpList(posting, fetchImpl);
  if (!list.rows) return verdict("unknown", "adp-api", false);
  const hit = list.rows.find((row) => adpIds(row).includes(String(posting.jobId)));
  return hit ? verdict("open", "adp-api") : verdict("closed", "adp-api");
}

async function checkApplyToJob(job, fetchImpl) {
  const posting = applytojobPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(fetchImpl, job.applyUrl);
  if (res.status === 404 || res.status === 410) return verdict("closed", "applytojob-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "applytojob-page", false);
  if (/no longer|job not found|position is closed|this job is closed/i.test(res.body) && !/job-description|resumator-job/i.test(res.body)) {
    return verdict("closed", "applytojob-page");
  }
  if (res.status === 200 && (res.body.includes(posting.id) || /job-description|resumator-job-description/i.test(res.body))) {
    return verdict("open", "applytojob-page");
  }
  return verdict("unknown", "applytojob-page", false);
}

async function checkUkg(job, fetchImpl) {
  const posting = ukgPosting(job.applyUrl);
  if (!posting) return null;
  const res = await request(fetchImpl, posting.url);
  if (res.status === 404 || res.status === 410) return verdict("closed", "ukg-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "ukg-page", false);
  if (/opportunity (?:is )?not found|no longer available|job not found/i.test(res.body)) return verdict("closed", "ukg-page");
  if (res.status === 200 && res.body.includes(posting.opportunityId) && /"Title"|OpportunityDetail/i.test(res.body)) {
    return verdict("open", "ukg-page");
  }
  return verdict("unknown", "ukg-page", false);
}

async function checkSuccessFactors(job, fetchImpl) {
  if (!successFactorsPosting(job.applyUrl)) return null;
  const res = await request(fetchImpl, job.applyUrl);
  if (res.status === 404 || res.status === 410) return verdict("closed", "successfactors-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "successfactors-page", false);
  if (/sorry,? this position has been filled|position has been filled/i.test(res.body)) {
    return verdict("closed", "successfactors-page");
  }
  if (res.status === 200 && /jobdescription|jobTitle/i.test(res.body) && mentionsTitle(res.body, job.title.replace(/\([^)]*\)/g, " "))) {
    return verdict("open", "successfactors-page");
  }
  return verdict("unknown", "successfactors-page", false);
}

async function checkPaycom(job, fetchImpl) {
  const posting = paycomPosting(job.applyUrl);
  if (!posting) return null;
  const session = await paycomSession(posting.portal, fetchImpl);
  const detail = await paycomDetail(session, posting.jobId, fetchImpl);
  return verdict(classifyPaycomDetail({ ...detail, jobId: posting.jobId }), "paycom-api");
}

async function checkWorkgr8(job, fetchImpl) {
  if (!/\.workgr8\.com\/jobs\/\d+/i.test(job.applyUrl)) return null;
  const res = await request(fetchImpl, job.applyUrl);
  if (res.status === 404 || res.status === 410) return verdict("closed", "workgr8-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "workgr8-page", false);
  if (/job not found|no longer available|this job has been closed/i.test(res.body)) return verdict("closed", "workgr8-page");
  if (res.status === 200 && /"@type"\s*:\s*"JobPosting"/i.test(res.body) && mentionsTitle(res.body, job.title)) {
    return verdict("open", "workgr8-page");
  }
  return verdict("unknown", "workgr8-page", false);
}

async function checkIcims(job, fetchImpl) {
  if (!/icims\.com/i.test(job.applyUrl)) return null;
  const res = await request(fetchImpl, job.applyUrl);
  if (res.status === 404 || res.status === 410) return verdict("closed", "icims-page");
  if (res.status === 403 || res.status === 429) return verdict("unknown", "icims-page", false);
  if (/job (?:is )?not found|no longer available|this job has been filled/i.test(res.body)) return verdict("closed", "icims-page");
  const id = postingId(job.applyUrl);
  if (res.status === 200 && id && res.body.includes(id) && mentionsTitle(res.body, job.title)) return verdict("open", "icims-page");
  return verdict("unknown", "icims-page", false);
}

const CHECKS = [
  checkPaycom,
  checkWorkday,
  checkGreenhouse,
  checkLever,
  checkRippling,
  checkBamboo,
  checkSmart,
  checkPaylocity,
  checkAdp,
  checkApplyToJob,
  checkUkg,
  checkSuccessFactors,
  checkWorkgr8,
  checkIcims,
];

export async function checkAts(job, fetchImpl = fetch) {
  for (const check of CHECKS) {
    const result = await check(job, fetchImpl);
    if (result) return result;
  }
  return null;
}

export function detectionMethod(applyUrl) {
  if (paycomPosting(applyUrl)) return "paycom-api";
  if (workdayTarget(applyUrl)) return "workday-cxs";
  if (greenhousePosting(applyUrl)) return "greenhouse-api";
  if (leverPosting(applyUrl)) return "lever-api";
  if (ripplingPosting(applyUrl)) return "rippling-api";
  if (bambooPosting(applyUrl)) return "bamboohr-api";
  if (smartPosting(applyUrl)) return "smartrecruiters-api";
  if (paylocityId(applyUrl)) return "paylocity-page";
  if (adpPosting(applyUrl)) return "adp-api";
  if (applytojobPosting(applyUrl)) return "applytojob-page";
  if (ukgPosting(applyUrl)) return "ukg-page";
  if (successFactorsPosting(applyUrl)) return "successfactors-page";
  if (/\.workgr8\.com\/jobs\//i.test(applyUrl)) return "workgr8-page";
  if (/icims\.com/i.test(applyUrl)) return "icims-page";
  if (/myworkdayjobs\.com/i.test(applyUrl)) return "workday-cxs";
  return "page";
}
