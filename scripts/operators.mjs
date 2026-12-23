// Builds the operator directory from parsed public postings.
// Every value on a card comes from a published letter. Anything not stated is left off.

import { escapeHtml, slugify } from "./html-utils.mjs";
import { AIRCRAFT_FAMILIES, STATE_NAMES, canonicalEmployer } from "./parse-issue.mjs";

const UNNAMED = "Not listed";
const TOP_FAMILY_CHIPS = 6;

// Words that look like an aircraft family but are not one: Falcon Field is an airport, and a
// Cherokee is a Piper, not a Cessna.
const NOT_AIRCRAFT = /\bfalcon field\b|\bcherokee\b/gi;

// Aircraft the letters name literally that the shared family list does not match.
const EXTRA_AIRCRAFT = [
  { slug: "crj", name: "CRJ", re: /\bcrj-?\d{3}\b/i },
  { slug: "learjet", name: "Learjet", re: /\blear\s?\d{2}\b/i },
  { slug: "cherokee", name: "Cherokee", re: /\bcherokee\b/i },
  { slug: "ce-500", name: "CE-500", re: /\bce-?500\b/i },
  { slug: "baron", name: "Baron", re: /\bbaron\b/i },
];

export function operatorKey(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "");
}

function postingText(job) {
  return [job.title, ...(job.requirements || []), job.notes].filter(Boolean).join(" · ");
}

export function postingAircraft(job) {
  const text = postingText(job);
  const clean = text.replace(NOT_AIRCRAFT, " ");
  const everything = [text, job.employer, job.location].filter(Boolean).join(" · ");
  const found = new Map();
  for (const slug of job.aircraftFamilies || []) {
    const family = AIRCRAFT_FAMILIES.find((item) => item.slug === slug);
    if (!family) continue;
    // A family with no match in this text came from an earlier printing of the same posting.
    if (family.re.test(clean) || !family.re.test(everything)) found.set(slug, family.name);
  }
  for (const extra of EXTRA_AIRCRAFT) {
    if (extra.re.test(text)) found.set(extra.slug, extra.name);
  }
  return [...found].map(([slug, name]) => ({ slug, name }));
}

// "Part 121 or 135 PIC: 3 yrs" describes the pilot, so requirement lines never set a tag.
export function postingOperations(job) {
  const text = [job.title, job.location, job.notes].filter(Boolean).join(" · ");
  const found = new Set();
  for (const match of text.matchAll(/\bpart\s*(91k|91|121|125|133|135|141|61)\b(?!\s*(?:or\s*\d+\s*)?(?:experience|pic|time|current|checkride|minimums))/gi)) {
    found.add(`Part ${match[1].toUpperCase()}`);
  }
  return [...found];
}

export function postingBase(job) {
  const location = String(job.location || "").trim();
  const isPlace = location && !/\bpart\s*\d+|\bapplication\b/i.test(location);
  const base = isPlace ? location : "";
  if (!job.icao || base.includes(job.icao)) return base;
  return [base, job.icao].filter(Boolean).join(" · ");
}

function postingIssues(job) {
  return [
    { slug: job.issueSlug, title: job.issueTitle, date: job.issueDate },
    ...(job.alsoListedIn || []).map(({ slug, title, date }) => ({ slug, title, date })),
  ].filter((issue) => issue.slug);
}

function byDateDesc(a, b) {
  return Date.parse(b.date) - Date.parse(a.date);
}

export function groupOperators(jobs) {
  const groups = new Map();
  let unnamed = 0;
  for (const job of jobs) {
    const name = canonicalEmployer(job.employer);
    const key = operatorKey(name);
    if (!key || name === UNNAMED) {
      unnamed += 1;
      continue;
    }
    if (!groups.has(key)) groups.set(key, { name, jobs: [] });
    groups.get(key).jobs.push(job);
  }

  const used = new Set();
  const operators = [...groups.values()].map((group) => {
    const issues = new Map();
    const aircraft = new Map();
    const operations = new Set();
    const bases = new Set();
    const pay = [];
    let bonus = "";
    const states = new Set();
    const aliases = new Set();
    for (const job of group.jobs) {
      for (const alias of job.employerListedAs || []) if (alias && alias !== group.name) aliases.add(alias);
      for (const issue of postingIssues(job)) if (!issues.has(issue.slug)) issues.set(issue.slug, issue);
      for (const item of postingAircraft(job)) aircraft.set(item.slug, item);
      for (const operation of postingOperations(job)) operations.add(operation);
      const base = postingBase(job);
      if (base) bases.add(base);
      if (job.state) states.add(STATE_NAMES[job.state]);
      if (job.payText && job.payUnit === "bonus") bonus = job.payText;
      else if (job.payText) pay.push({ title: job.title, text: job.payText });
    }
    const sortedIssues = [...issues.values()].sort(byDateDesc);
    let slug = slugify(group.name) || "operator";
    for (let n = 2; used.has(slug); n += 1) slug = `${slugify(group.name) || "operator"}-${n}`;
    used.add(slug);
    return {
      name: group.name,
      aliases: [...aliases],
      slug,
      count: group.jobs.length,
      bases: [...bases],
      states: [...states],
      aircraft: [...aircraft.values()],
      operations: [...operations],
      pay,
      bonus,
      issues: sortedIssues,
      lastSeen: sortedIssues.length ? sortedIssues[0].date : "",
    };
  });

  operators.sort(
    (a, b) =>
      b.count - a.count ||
      Date.parse(b.lastSeen) - Date.parse(a.lastSeen) ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  );
  return { operators, unnamed };
}

export function topFamilies(operators, limit = TOP_FAMILY_CHIPS) {
  const counts = new Map();
  for (const operator of operators) {
    for (const { slug, name } of operator.aircraft) {
      const entry = counts.get(slug) || { slug, name, count: 0 };
      entry.count += 1;
      counts.set(slug, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function operatorCard(operator, { formatDate, aircraftPages }) {
  const search = [
    operator.name,
    ...operator.aircraft.map((item) => item.name),
    ...operator.bases,
    ...operator.states,
    ...operator.operations,
  ]
    .join(" ")
    .toLowerCase();
  const tags = [
    ...operator.operations.map((name) => `<span class="badge op-tag">${escapeHtml(name)}</span>`),
    ...operator.aircraft.map(({ slug, name }) =>
      aircraftPages.has(slug)
        ? `<a class="badge" href="/aircraft/${slug}/">${escapeHtml(name)}</a>`
        : `<span class="badge">${escapeHtml(name)}</span>`
    ),
  ].join("");
  const pay = operator.pay
    .map((item) => `<p class="op-pay"><span>Pay listed</span> ${escapeHtml(item.title)}: ${escapeHtml(item.text)}</p>`)
    .join("");
  const bonus = operator.bonus ? `<p class="op-pay"><span>Bonus listed</span> ${escapeHtml(operator.bonus)}</p>` : "";
  const issues = operator.issues
    .map((issue) => `<li><a href="/issue/${escapeHtml(issue.slug)}/">${escapeHtml(issue.title)}</a></li>`)
    .join("");
  return `            <article class="glass-card op-card" id="${operator.slug}" data-name="${escapeHtml(operator.name)}" data-count="${operator.count}" data-seen="${escapeHtml(operator.lastSeen)}" data-ops="${escapeHtml(operator.operations.join("|"))}" data-aircraft="${escapeHtml(operator.aircraft.map((item) => item.slug).join("|"))}" data-pay="${operator.pay.length ? "1" : ""}" data-search="${escapeHtml(search)}">
              <div class="op-head"><h2>${escapeHtml(operator.name)}</h2><span class="op-count">${plural(operator.count, "posting")}</span></div>
              ${operator.aliases.length ? `<p class="op-alias">Also listed as ${escapeHtml(operator.aliases.join(", "))}</p>` : ""}
              <p class="op-base">${operator.bases.length ? escapeHtml(operator.bases.join(" / ")) : "Base not listed"}</p>
              ${tags ? `<div class="badge-row">${tags}</div>` : ""}${pay}${bonus}
              <div class="op-source"><p>Last seen <time datetime="${escapeHtml(operator.lastSeen)}">${escapeHtml(formatDate(operator.lastSeen))}</time></p><ul>${issues}</ul></div>
              <a class="op-board" href="/jobs/?q=${encodeURIComponent(operator.name)}">View on jobs board<span class="op-sr">: ${escapeHtml(operator.name)}</span></a>
            </article>`;
}

export function renderOperatorsMain({ operators, unnamed, postingCount, issueCount, formatDate, aircraftPages }) {
  const chip = (value, label) =>
    `<button class="chip" type="button" data-filter="${value}" aria-pressed="${value === "all"}">${escapeHtml(label)}</button>`;
  const chips = [chip("all", "All")];
  if (operators.some((operator) => operator.operations.includes("Part 135"))) chips.push(chip("part-135", "Part 135"));
  if (operators.some((operator) => operator.pay.length)) chips.push(chip("pay", "Pay listed"));
  for (const family of topFamilies(operators)) chips.push(chip(`aircraft:${family.slug}`, family.name));
  const unnamedNote = unnamed
    ? `\n          <p class="muted">${plural(unnamed, "public posting")} did not name an employer and ${unnamed === 1 ? "is" : "are"} not shown here.</p>`
    : "";
  return `      <section class="page-hero operators-page">
          <p class="kicker">Flight department directory</p>
          <h1>Operators</h1>
          <p class="lede op-lede">Every operator and employer named in Tarmac Time’s public archive: issues older than 30 days. Newer postings go to <a href="#join">the newsletter</a> first. A listed role may have closed.</p>${unnamedNote}
          <div class="kpi-strip" role="list">
            <div class="kpi" role="listitem"><strong>${operators.length}</strong><span>Operators</span></div>
            <div class="kpi" role="listitem"><strong>${postingCount}</strong><span>Public postings</span></div>
            <div class="kpi" role="listitem"><strong>${issueCount}</strong><span>Public issues</span></div>
          </div>
          <form class="op-filters" id="operator-filters" role="search" hidden>
            <div class="op-fields">
              <input id="operator-q" type="search" placeholder="Operator, aircraft, base or ICAO" aria-label="Search operators" autocomplete="off" />
              <select id="operator-sort" aria-label="Sort operators">
                <option value="postings">Most postings</option>
                <option value="recent">Most recently seen</option>
                <option value="name">A–Z</option>
              </select>
            </div>
            <div class="pill-row" role="group" aria-label="Filter operators">${chips.join("")}</div>
          </form>
          <p class="muted op-result" id="operator-count" aria-live="polite">${plural(operators.length, "operator")}</p>
          <div class="op-grid" id="operator-grid">
${operators.map((operator) => operatorCard(operator, { formatDate, aircraftPages })).join("\n")}
          </div>
          <p class="panel" id="operator-empty" hidden>No operators match that search. <button class="chip" type="button" id="operator-clear">Clear filters</button></p>
        </section>`;
}

export function operatorsLd({ operators, canonical, title, description, site }) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": canonical,
    url: canonical,
    name: title,
    description,
    isPartOf: { "@type": "WebSite", name: "Tarmac Time", url: `${site}/` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: operators.length,
      itemListElement: operators.map((operator, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: operator.name,
        url: `${canonical}#${operator.slug}`,
      })),
    },
  };
}
