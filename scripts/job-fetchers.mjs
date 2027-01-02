// One fetcher per applicant tracking system, reusable for any employer on it. list() returns every
// opening of a board as { title, url, city, state, country, posted, description, payMin, payMax },
// and throws when the response is incomplete or unreadable. detail() adds what the list leaves out.
// Only public pages and feeds are read: no logins, cookies, or keys.
import { decodeEntities, stripTags } from "./parse-issue.mjs";

const TIMEOUT = 20000;
const MAX_PAGES = 60;
const HEADERS = {
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent": "Mozilla/5.0 (compatible; JobLinkCheck/1.0)",
};

// Paylocity and Workday answer 429 when one address asks too quickly. Requests to each of them go
// one at a time with a gap, and a 429 is asked again after a wait.
const PACED = [
  { key: "paylocity", host: /(^|\.)paylocity\.com$/i, gap: 2000 },
  { key: "workday", host: /(^|\.)myworkdayjobs\.com$/i, gap: 1000 },
];
const RETRY_WAITS = [10000, 30000, 60000];

export function politeFetch(fetchImpl = fetch, { sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const queues = new Map();
  // A host that stays limited is not waited on again and again.
  const givenUp = new Set();
  return async (url, options = {}) => {
    let hostname = "";
    try {
      hostname = new URL(url).hostname;
    } catch {
      // Not an address; let fetch report it.
    }
    const paced = PACED.find((item) => item.host.test(hostname));
    if (!paced) return fetchImpl(url, options);
    const turn = (queues.get(paced.key) || Promise.resolve()).then(async () => {
      for (let attempt = 0; ; attempt += 1) {
        // Each try gets its own time limit; the caller's started before the wait in line.
        const response = await fetchImpl(url, options.signal ? { ...options, signal: AbortSignal.timeout(TIMEOUT) } : options);
        if (response.status !== 429) {
          givenUp.delete(paced.key);
          return response;
        }
        if (attempt >= RETRY_WAITS.length || givenUp.has(paced.key)) {
          givenUp.add(paced.key);
          return response;
        }
        const asked = Number(response.headers?.get?.("retry-after")) * 1000;
        await sleep(asked > 0 ? Math.min(asked, 120000) : RETRY_WAITS[attempt]);
      }
    });
    queues.set(
      paced.key,
      turn.catch(() => {}).then(() => sleep(paced.gap))
    );
    return turn;
  };
}

async function request(fetchImpl, url, { body, accept, headers } = {}) {
  const response = await fetchImpl(url, {
    method: body ? "POST" : "GET",
    redirect: "follow",
    headers: {
      ...HEADERS,
      Accept: accept || "text/html,application/xhtml+xml,*/*;q=0.8",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

const text = async (fetchImpl, url, options) => (await request(fetchImpl, url, options)).text();
const json = async (fetchImpl, url, options = {}) => (await request(fetchImpl, url, { accept: "application/json", ...options })).json();

function need(value, url) {
  if (!Array.isArray(value)) throw new Error(`Unreadable response from ${url}`);
  return value;
}

export function jsonLdJob(html) {
  for (const [, source] of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(source);
      const found = [].concat(data, data?.["@graph"] || []).find((node) => node?.["@type"] === "JobPosting");
      if (found) return found;
    } catch {
      // One broken block does not hide the others.
    }
  }
  return null;
}

// Only a yearly salary the posting states.
function yearlyPay(unit, min, max) {
  if (!/^(year|yearly|annual|annually|per-year-salary|1 year|yr)$/i.test(String(unit || ""))) return {};
  return min ? { payMin: Math.round(Number(min)), payMax: Math.round(Number(max || min)) } : {};
}

function fromJsonLd(html) {
  const posting = jsonLdJob(html);
  if (!posting) return null;
  const address = [].concat(posting.jobLocation || [])[0]?.address || {};
  const salary = posting.baseSalary?.value || {};
  return {
    description: posting.description || "",
    ...(address.addressLocality ? { city: address.addressLocality } : {}),
    ...(address.addressRegion ? { state: address.addressRegion } : {}),
    ...(posting.datePosted ? { posted: posting.datePosted } : {}),
    ...yearlyPay(salary.unitText, salary.minValue ?? salary.value, salary.maxValue),
  };
}

// recruiting.paylocity.com/recruiting/jobs/All/<company id>
const paylocity = {
  async list(feed, fetchImpl) {
    const url = `https://recruiting.paylocity.com/recruiting/jobs/All/${feed.board}`;
    const page = await text(fetchImpl, url);
    const data = page.match(/window\.pageData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    const jobs = need(data && JSON.parse(data[1]).Jobs, url);
    return jobs
      .filter((job) => !job.IsInternal)
      .map((job) => ({
        title: job.JobTitle,
        url: `https://recruiting.paylocity.com/Recruiting/Jobs/Details/${job.JobId}`,
        city: job.JobLocation?.City,
        state: job.JobLocation?.State,
        country: job.JobLocation?.Country,
        posted: job.PublishedDate,
      }));
  },
  async detail(job, feed, fetchImpl) {
    const page = await text(fetchImpl, job.url);
    // Some postings carry no structured data, only the written description.
    const written = page.match(/class="job-preview-details"[^>]*>([\s\S]*?)(?:<script\b|<\/body>)/)?.[1];
    const facts = fromJsonLd(page) || (written ? { description: written } : null);
    if (!facts) throw new Error("No posting data");
    // The list's own location is the one shown to applicants.
    delete facts.city;
    delete facts.state;
    delete facts.posted;
    return facts;
  },
};

// <tenant>.<wdN>.myworkdayjobs.com/<site>. `search` narrows a large board before the title filter.
const workday = {
  async list(feed, fetchImpl) {
    const tenant = feed.host.split(".")[0];
    const api = `https://${feed.host}/wday/cxs/${tenant}/${feed.site}/jobs`;
    const found = new Map();
    for (const searchText of [].concat(feed.search || "pilot")) {
      let total = 0;
      for (let offset = 0; ; offset += 20) {
        if (offset >= MAX_PAGES * 20) throw new Error(`${api} has too many results; narrow the search`);
        const data = await json(fetchImpl, api, { body: { appliedFacets: feed.facets || {}, limit: 20, offset, searchText } });
        const rows = need(data.jobPostings, api);
        // Only the first page is sure to report the total.
        if (offset === 0) total = data.total || 0;
        for (const row of rows) {
          if (row.externalPath) found.set(row.externalPath, row);
        }
        if (!rows.length || offset + rows.length >= total) break;
      }
    }
    return [...found.values()].map((row) => ({
      title: row.title,
      url: `https://${feed.host}/en-US/${feed.site}${row.externalPath}`,
    }));
  },
  async detail(job, feed, fetchImpl) {
    const tenant = feed.host.split(".")[0];
    const path = job.url.slice(job.url.indexOf(`/${feed.site}/`) + feed.site.length + 1);
    const data = await json(fetchImpl, `https://${feed.host}/wday/cxs/${tenant}/${feed.site}${path}`);
    const info = data.jobPostingInfo;
    if (!info) throw new Error("No posting data");
    const place = info.jobRequisitionLocation?.descriptor || info.location || "";
    // "Boston, MA", "US-MA-Boston", "Andover, Massachusetts".
    const coded = place.match(/\bUS-([A-Z]{2})-([A-Za-z .'-]+)/);
    const plain = place.match(/^([A-Za-z .'-]+),\s*([A-Za-z ]{2,20})\b/);
    return {
      description: info.jobDescription || "",
      city: coded ? coded[2].trim() : plain?.[1],
      state: coded ? coded[1] : plain?.[2],
      country: info.country?.descriptor,
      posted: info.startDate,
    };
  },
};

const greenhouse = {
  async list(feed, fetchImpl) {
    const url = `https://boards-api.greenhouse.io/v1/boards/${feed.board}/jobs?content=true&pay_transparency=true`;
    const jobs = need((await json(fetchImpl, url)).jobs, url);
    return jobs.map((job) => {
      const [city, state] = String(job.location?.name || "").split(/[;|]/)[0].split(",").map((part) => part.trim());
      const pay = job.pay_input_ranges?.length === 1 ? job.pay_input_ranges[0] : null;
      return {
        title: job.title,
        url: job.absolute_url,
        city,
        state,
        posted: job.first_published,
        description: decodeEntities(job.content || ""),
        // Greenhouse does not name the pay period, so only a yearly-sized figure is read.
        ...(pay && pay.currency_type === "USD" && pay.min_cents >= 2_000_000_00 / 100
          ? { payMin: pay.min_cents / 100, payMax: pay.max_cents / 100 }
          : {}),
      };
    });
  },
};

const lever = {
  async list(feed, fetchImpl) {
    const url = `https://api.lever.co/v0/postings/${feed.board}?mode=json`;
    const jobs = need(await json(fetchImpl, url), url);
    return jobs.map((job) => {
      const [city, state] = String(job.categories?.location || "").split(",").map((part) => part.trim());
      return {
        title: job.text,
        url: job.hostedUrl,
        city,
        state,
        country: job.country,
        posted: job.createdAt ? new Date(job.createdAt).toISOString() : "",
        description: [job.descriptionPlain, ...(job.lists || []).map((list) => list.content), job.additionalPlain].join(" "),
        ...yearlyPay(job.salaryRange?.interval, job.salaryRange?.min, job.salaryRange?.max),
      };
    });
  },
};

// <company>.applytojob.com (JazzHR)
const applytojob = {
  async list(feed, fetchImpl) {
    const url = `https://${feed.board}.applytojob.com/apply`;
    const page = await text(fetchImpl, url);
    // Two page themes: a plain list, and "resumator" job boxes.
    const items = [
      ...page.matchAll(/<a href="([^"]+\/apply\/[A-Za-z0-9]{8,}[^"]*)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a href="[^"]+\/apply\/|$)/g),
    ];
    if (!items.length && !/no (current )?(open )?(positions|openings|jobs)/i.test(page)) throw new Error(`Unreadable response from ${url}`);
    return items.map(([, href, title, after]) => {
      const where = stripTags(
        after.match(/fa-map-marker['"]><\/i>([^<]*)/)?.[1] || after.match(/resumator-job-location[^>]*>[^<]*<\/span>([^<]*)/)?.[1] || ""
      );
      const [city, state] = where.split(",").map((part) => part.trim());
      return { title: stripTags(title), url: new URL(href, url).toString(), city, state };
    });
  },
  async detail(job, feed, fetchImpl) {
    const page = await text(fetchImpl, job.url);
    const facts = fromJsonLd(page) || { description: page.match(/id="(?:resumator-)?job-description"[^>]*>([\s\S]*?)(?=<div id="resumator-|<form\b|<\/body>)/)?.[1] };
    if (!facts.description) throw new Error("No posting data");
    delete facts.city;
    delete facts.state;
    return facts;
  },
};

const smartrecruiters = {
  async list(feed, fetchImpl) {
    const jobs = [];
    for (let offset = 0; offset < MAX_PAGES * 100; offset += 100) {
      const url = `https://api.smartrecruiters.com/v1/companies/${feed.board}/postings?limit=100&offset=${offset}`;
      const data = await json(fetchImpl, url);
      jobs.push(...need(data.content, url));
      if (jobs.length >= data.totalFound || !data.content.length) break;
    }
    return jobs.map((job) => ({
      title: job.name,
      url: `https://jobs.smartrecruiters.com/${feed.board}/${job.id}`,
      city: job.location?.city,
      state: job.location?.region,
      country: job.location?.country,
      posted: job.releasedDate,
      id: job.id,
    }));
  },
  async detail(job, feed, fetchImpl) {
    const data = await json(fetchImpl, `https://api.smartrecruiters.com/v1/companies/${feed.board}/postings/${job.id}`);
    const sections = data.jobAd?.sections;
    if (!sections) throw new Error("No posting data");
    return { description: Object.values(sections).map((section) => section?.text || "").join(" ") };
  },
};

// ats.rippling.com/<board>
const rippling = {
  async list(feed, fetchImpl) {
    const url = `https://api.rippling.com/platform/api/ats/v1/board/${feed.board}/jobs`;
    const rows = need(await json(fetchImpl, url), url);
    // One row per location. The first stands for the posting.
    const jobs = new Map();
    for (const row of rows) {
      if (jobs.has(row.uuid)) continue;
      const [city, state] = String(row.workLocation?.label || "").split(",").map((part) => part.trim());
      jobs.set(row.uuid, { title: row.name, url: row.url, city, state, id: row.uuid });
    }
    return [...jobs.values()];
  },
  async detail(job, feed, fetchImpl) {
    const data = await json(fetchImpl, `https://api.rippling.com/platform/api/ats/v1/board/${feed.board}/jobs/${job.id}`);
    const description = typeof data.description === "string" ? data.description : Object.values(data.description || {}).join(" ");
    if (!description) throw new Error("No posting data");
    return { description, posted: data.createdOn };
  },
};

// <company>.bamboohr.com/careers
const bamboohr = {
  async list(feed, fetchImpl) {
    const url = `https://${feed.board}.bamboohr.com/careers/list`;
    const jobs = need((await json(fetchImpl, url)).result, url);
    return jobs.map((job) => ({
      title: job.jobOpeningName,
      url: `https://${feed.board}.bamboohr.com/careers/${job.id}`,
      city: job.location?.city || job.atsLocation?.city,
      state: job.location?.state || job.atsLocation?.state,
      country: job.atsLocation?.country,
    }));
  },
  async detail(job, feed, fetchImpl) {
    const data = await json(fetchImpl, `${job.url}/detail`);
    const opening = data.result?.jobOpening;
    if (!opening) throw new Error("No posting data");
    return { description: opening.description || "", posted: opening.datePosted };
  },
};

// workforcenow.adp.com career center, identified by its cid and ccId.
const ADP = "https://workforcenow.adp.com/mascsr/default";
const adpQuery = (feed) => `cid=${feed.cid}&ccId=${feed.ccId || "19000101_000001"}&lang=en_US&locale=en_US`;

const adp = {
  async list(feed, fetchImpl) {
    const rows = [];
    for (let skip = 0; skip < MAX_PAGES * 20; skip += 20) {
      const url = `${ADP}/careercenter/public/events/staffing/v1/job-requisitions?${adpQuery(feed)}&$top=20&$skip=${skip}`;
      const data = await json(fetchImpl, url);
      const page = need(data.jobRequisitions, url);
      rows.push(...page);
      if (!page.length || rows.length >= (data.meta?.totalNumber || 0)) break;
    }
    return rows.map((row) => {
      const address = row.requisitionLocations?.[0]?.address || {};
      const external = row.customFieldGroup?.stringFields?.find((field) => field.nameCode?.codeValue === "ExternalJobID")?.stringValue;
      return {
        title: row.requisitionTitle,
        url: `${ADP}/mdf/recruitment/recruitment.html?${adpQuery(feed)}&jobId=${external || row.itemID}&selectedMenuKey=CareerCenter`,
        city: address.cityName,
        state: address.countrySubdivisionLevel1?.codeValue,
        country: address.country?.codeValue || address.countryCode,
        posted: row.postDate,
        id: row.itemID,
      };
    });
  },
  async detail(job, feed, fetchImpl) {
    const data = await json(fetchImpl, `${ADP}/careercenter/public/events/staffing/v1/job-requisitions/${job.id}?${adpQuery(feed)}`);
    if (!data.requisitionDescription) throw new Error("No posting data");
    return { description: data.requisitionDescription };
  },
};

// recruiting*.ultipro.com/<company>/JobBoard/<board> (UKG)
const ukg = {
  async list(feed, fetchImpl) {
    const base = `https://${feed.host}/${feed.company}/JobBoard/${feed.board}`;
    const url = `${base}/JobBoardView/LoadSearchResults`;
    const rows = [];
    for (let skip = 0; skip < MAX_PAGES * 50; skip += 50) {
      const data = await json(fetchImpl, url, {
        body: {
          opportunitySearch: {
            Top: 50,
            Skip: skip,
            QueryString: "",
            OrderBy: [{ Value: "postedDateDesc", PropertyName: "PostedDate", Ascending: false }],
            Filters: [],
          },
        },
      });
      const page = need(data.opportunities, url);
      rows.push(...page);
      if (!page.length || rows.length >= data.totalCount) break;
    }
    return rows.map((row) => {
      const address = row.Locations?.[0]?.Address || {};
      return {
        title: row.Title,
        url: `${base}/OpportunityDetail?opportunityId=${row.Id}`,
        city: address.City,
        state: address.State?.Code,
        country: address.Country?.Code,
        posted: row.PostedDate,
      };
    });
  },
  async detail(job, feed, fetchImpl) {
    const page = await text(fetchImpl, job.url);
    const source = page.match(/"Description"\s*:\s*("(?:[^"\\]|\\.)*")/);
    if (!source) throw new Error("No posting data");
    return { description: JSON.parse(source[1]) };
  },
};

// SAP SuccessFactors career sites: <host>/search/?q=pilot
const successfactors = {
  async list(feed, fetchImpl) {
    const found = new Map();
    const base = `https://${feed.host}${feed.path || ""}`;
    for (const query of [].concat(feed.search || ["pilot", "captain", "second in command", "first officer"])) {
      for (let start = 0; ; start += 25) {
        if (start >= MAX_PAGES * 25) throw new Error(`${base} has too many results`);
        const url = `${base}/search/?q=${encodeURIComponent(query)}&startrow=${start}`;
        const page = await text(fetchImpl, url);
        const links = [...page.matchAll(/<a\b([^>]*\bjobTitle-link\b[^>]*)>([\s\S]*?)<\/a>/g)];
        let added = 0;
        for (const [, attributes, title] of links) {
          const href = attributes.match(/href="([^"]+)"/)?.[1];
          if (!href) continue;
          const link = new URL(decodeEntities(href), url).toString();
          if (!found.has(link)) added += 1;
          found.set(link, { title: stripTags(title), url: link });
        }
        if (start === 0 && !links.length && !/jobTitle|no (open )?(positions|jobs)|no results/i.test(page)) {
          throw new Error(`Unreadable response from ${url}`);
        }
        const total = Number(page.match(/(?:of|Results[^<]*<b>[^<]*<\/b>[^<]*)\s*<b>\s*([\d,]+)/i)?.[1]?.replace(/,/g, ""));
        if (!added || (total && start + 25 >= total) || (!total && links.length < 25)) break;
      }
    }
    // `only` keeps one company's section of a shared site.
    return [...found.values()].filter((job) => !feed.only || job.url.includes(feed.only));
  },
  async detail(job, feed, fetchImpl) {
    const page = await text(fetchImpl, job.url);
    const description = page.match(/class="jobdescription"[^>]*>([\s\S]*?)<\/span>\s*<\/div>/)?.[1] ||
      page.match(/itemprop="description"[^>]*>([\s\S]*?)<\/(?:span|div)>\s*<\/div>/)?.[1];
    if (!description) throw new Error("No posting data");
    // ".../Teterboro, New Jersey, NJ, 07608" as the page's own location line.
    const meta = page.match(/itemprop="streetAddress"\s+content="([^"]+)"/)?.[1] ||
      stripTags(page.match(/class="jobGeoLocation"[^>]*>([\s\S]*?)<\/span>/)?.[1] || "");
    const parts = decodeEntities(meta).split(",").map((part) => part.trim()).filter((part) => part && !/^\d/.test(part));
    const tagged = (name) => decodeEntities(page.match(new RegExp(`itemprop="${name}"\\s+content="([^"]*)"`))?.[1] || "");
    const country = tagged("addressCountry") || (parts.at(-1) === "US" ? parts.pop() : "");
    const state = tagged("addressRegion") || (parts.length > 1 ? parts.at(-1) : "");
    const posted = Date.parse(tagged("datePosted"));
    return {
      description,
      city: tagged("addressLocality") || (state ? parts[0] : undefined),
      state,
      country,
      ...(posted ? { posted: new Date(posted).toISOString() } : {}),
    };
  },
};

// An employer's own careers pages with one page per opening. `link` matches an anchor, with the
// address as the first group and the title as the second. `pages` may hold {page}.
const html = {
  async list(feed, fetchImpl) {
    const found = new Map();
    for (const source of [].concat(feed.url)) {
      for (let page = 1; page <= (source.includes("{page}") ? MAX_PAGES : 1); page += 1) {
        const url = source.replace("{page}", page);
        let body;
        try {
          body = await text(fetchImpl, url);
        } catch (error) {
          if (page > 1 && / answered 404$/.test(error.message)) break;
          throw error;
        }
        const links = [...body.matchAll(new RegExp(feed.link, "gi"))];
        if (page === 1 && !links.length) throw new Error(`No openings read from ${url}`);
        let added = 0;
        for (const [, href, title] of links) {
          const link = new URL(decodeEntities(href), url).toString();
          if (!found.has(link)) added += 1;
          found.set(link, { title: stripTags(title), url: link });
        }
        if (!added) break;
      }
    }
    return [...found.values()];
  },
  async detail(job, feed, fetchImpl) {
    const body = (await text(fetchImpl, job.url)).replace(/<(script|style|noscript|template|nav|header|footer)\b(?![^>]*ld\+json)[\s\S]*?<\/\1>/gi, " ");
    const facts = fromJsonLd(body) || { description: feed.body ? body.match(new RegExp(feed.body, "i"))?.[1] : body };
    if (!facts.description) throw new Error("No posting data");
    if (feed.place && !facts.city) {
      const found = stripTags(body).match(new RegExp(feed.place));
      if (found) Object.assign(facts, { city: found[1], state: found[2] });
    }
    return facts;
  },
};

// <company>.workgr8.com. The board is drawn by script, but the sitemap lists every opening
// and each posting page carries its own data.
const workgr8 = {
  // The address is all the sitemap says, so the real title comes from the posting.
  slugTitle: true,
  async list(feed, fetchImpl) {
    const url = `https://${feed.board}.workgr8.com/sitemap.xml`;
    const links = [...(await text(fetchImpl, url)).matchAll(/<loc>\s*(https:\/\/[^<\s]+\/jobs\/\d+\/([a-z0-9-]+))\s*<\/loc>/g)];
    if (!links.length) throw new Error(`No openings read from ${url}`);
    return links.map(([, link, slug]) => ({ title: slug.replaceAll("-", " "), url: link }));
  },
  async detail(job, feed, fetchImpl) {
    const page = await text(fetchImpl, job.url);
    const facts = fromJsonLd(page);
    const title = jsonLdJob(page)?.title || page.match(/property="og:title" content="([^"]*?) at [^"]*"/)?.[1];
    if (!facts || !title) throw new Error("No posting data");
    return { ...facts, title: decodeEntities(title) };
  },
};

// Paycom career pages are a JavaScript app. The HTML shell embeds an anonymous session
// token and the regional API host. The job list is POST /api/ats/job-posting-previews/search
// and one posting is GET /api/ats/job-postings/{id}. A closed posting still serves
// JobPosting JSON-LD on the public HTML page, so open/closed has to come from this API.
const PAYCOM_HOST = "https://www.paycomonline.net";
const paycomSessions = new WeakMap();

export function paycomPosting(applyUrl) {
  try {
    const url = new URL(applyUrl);
    if (!url.hostname.endsWith("paycomonline.net")) return null;
    const match = url.pathname.match(/\/portal\/([A-Fa-f0-9]+)\/jobs\/(\d+)/i);
    return match ? { portal: match[1], jobId: match[2] } : null;
  } catch {
    return null;
  }
}

function jsonAfter(html, marker) {
  const start = String(html).indexOf(marker);
  if (start < 0) return null;
  const from = String(html).indexOf("{", start);
  if (from < 0) return null;
  let depth = 0;
  let quoted = false;
  for (let at = from; at < html.length; at += 1) {
    const char = html[at];
    if (quoted) {
      if (char === "\\") at += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(from, at + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function paycomSessionFromHtml(html) {
  const configs = jsonAfter(html, "configsFromHost");
  if (!configs?.sessionJWT || !configs.libConfig) return null;
  try {
    const lib = typeof configs.libConfig === "string" ? JSON.parse(configs.libConfig) : configs.libConfig;
    const base = String(lib.atsPortalMantleServiceUrl || "").replace(/\/+$/, "");
    return base ? { jwt: configs.sessionJWT, base } : null;
  } catch {
    return null;
  }
}

export async function paycomSession(portal, fetchImpl = fetch) {
  let byPortal = paycomSessions.get(fetchImpl);
  if (!byPortal) {
    byPortal = new Map();
    paycomSessions.set(fetchImpl, byPortal);
  }
  const key = String(portal).toUpperCase();
  if (!byPortal.has(key)) {
    byPortal.set(
      key,
      (async () => {
        const page = await text(fetchImpl, `${PAYCOM_HOST}/v4/ats/web.php/portal/${portal}/career-page`);
        const session = paycomSessionFromHtml(page);
        if (!session) throw new Error(`No Paycom session for ${portal}`);
        return session;
      })()
    );
  }
  return byPortal.get(key);
}

function paycomAuth(session) {
  return { Authorization: session.jwt, Origin: PAYCOM_HOST, Referer: `${PAYCOM_HOST}/` };
}

export async function paycomDetail(session, jobId, fetchImpl = fetch) {
  const url = `${session.base}/api/ats/job-postings/${jobId}`;
  const response = await fetchImpl(url, {
    redirect: "follow",
    headers: {
      ...HEADERS,
      Accept: "application/json",
      ...paycomAuth(session),
    },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const body = await response.text();
  return { status: response.status, body };
}

export function classifyPaycomDetail({ status, body = "", jobId }) {
  if (status === 404 || status === 410) return "closed";
  if (/active job posting not found/i.test(body)) return "closed";
  if (status < 200 || status >= 300) return "unknown";
  try {
    const posting = JSON.parse(body)?.jobPosting;
    if (!posting) return "unknown";
    if (posting.applyAvailable === false) return "closed";
    return String(posting.jobId) === String(jobId) ? "open" : "unknown";
  } catch {
    return "unknown";
  }
}

function paycomPlace(raw) {
  const text = String(raw || "").split(";")[0].trim();
  const match = text.match(/([^,]+),\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/);
  if (!match) return { city: "", state: "", country: "US" };
  const city = match[1].split(" - ").pop().replace(/\s+/g, " ").trim();
  return { city, state: match[2].toUpperCase(), country: "US" };
}

function paycomGoogleJob(posting) {
  const raw = posting?.googleJobJson;
  if (!raw) return null;
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

const paycom = {
  async list(feed, fetchImpl) {
    const session = await paycomSession(feed.portal, fetchImpl);
    const found = [];
    let skip = 0;
    let total = Infinity;
    while (skip < total) {
      if (skip >= MAX_PAGES * 50) throw new Error(`Paycom portal ${feed.portal} has too many results`);
      const data = await json(fetchImpl, `${session.base}/api/ats/job-posting-previews/search`, {
        body: { skip, take: 50, filtersForQuery: { sortOption: "" } },
        headers: paycomAuth(session),
      });
      const rows = need(data.jobPostingPreviews, feed.portal);
      if (skip === 0) total = Number(data.jobPostingPreviewsCount ?? rows.length);
      if (!rows.length) break;
      for (const row of rows) {
        const place = paycomPlace(row.locations);
        found.push({
          title: row.jobTitle,
          url: `${PAYCOM_HOST}/v4/ats/web.php/portal/${feed.portal}/jobs/${row.jobId}`,
          city: place.city,
          state: place.state,
          country: place.country,
          id: String(row.jobId),
        });
      }
      skip += rows.length;
    }
    if (Number.isFinite(total) && found.length < total) throw new Error(`Incomplete Paycom list for ${feed.portal}`);
    return found;
  },
  async detail(job, feed, fetchImpl) {
    const session = await paycomSession(feed.portal, fetchImpl);
    const { status, body } = await paycomDetail(session, job.id, fetchImpl);
    if (status !== 200) throw new Error(`Paycom job ${job.id} answered ${status}`);
    const posting = JSON.parse(body)?.jobPosting;
    if (!posting) throw new Error("No posting data");
    const google = paycomGoogleJob(posting) || {};
    const address = [].concat(google.jobLocation || [])[0]?.address || {};
    const salary = google.baseSalary?.value || {};
    const description = [posting.description, posting.qualifications].filter(Boolean).join("\n");
    return {
      description,
      ...(address.addressLocality || posting.city ? { city: address.addressLocality || posting.city } : {}),
      ...(address.addressRegion ? { state: address.addressRegion } : {}),
      ...(address.addressCountry ? { country: address.addressCountry } : {}),
      ...(google.datePosted ? { posted: google.datePosted } : {}),
      ...yearlyPay(salary.unitText, salary.minValue ?? salary.value, salary.maxValue),
    };
  },
};

export const FETCHERS = {
  adp,
  applytojob,
  bamboohr,
  greenhouse,
  html,
  lever,
  paycom,
  paylocity,
  rippling,
  smartrecruiters,
  successfactors,
  ukg,
  workday,
  workgr8,
};
