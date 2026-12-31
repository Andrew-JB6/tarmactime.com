#!/usr/bin/env node
// Rebuilds data/jobs.json, the homepage job sections, the operator directory,
// the SEO landing pages, and sitemap.xml from issues published more than 30 days ago.
// Past-issue pages (/archive/ and /issue/<slug>/) and /contract-jobs/ are no longer published.
//
// The worker's /posts list has titles, dates, and slugs only. Full HTML comes
// from the beehiiv API (expand free_rss_content → data.content.free.rss),
// which is the lightly styled feed beehiiv documents for an external site.
// Set BEEHIIV_API_KEY (and optionally BEEHIIV_PUBLICATION_ID) for that request.
// ISSUE_BODIES_JSON can stand in for the API when replaying saved HTML.

import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const POSTS_URL = "https://tarmactime-signup.tarmactime.workers.dev/posts";
// Days an issue belongs to subscribers before its jobs reach the public board. 0 posts them at once.
const DELAY_DAYS = process.env.ISSUE_DELAY_DAYS ? Number(process.env.ISSUE_DELAY_DAYS) : 30;
if (!(DELAY_DAYS >= 0)) throw new Error("ISSUE_DELAY_DAYS must be a number of days.");
export const PUBLIC_ISSUE_AGE_MS = DELAY_DAYS * 24 * 60 * 60 * 1000;
export const DEFAULT_PUBLICATION_ID = "pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06";

const SITE = "https://tarmactime.com";
const POST_ID =
  /^post_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_ID = /^[A-Za-z][\w-]*$/;
const ALLOWED_TAGS = new Set([
  "p", "br", "hr", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li",
  "h2", "h3", "h4", "blockquote", "img", "span", "div", "mark", "sup", "sub",
  "figure", "figcaption",
]);
const DROP_TAGS = [
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet",
  "form", "input", "button", "textarea", "select", "option", "link", "meta",
  "base", "noscript", "template", "head", "title", "svg", "math",
];
const EMOJI = {
  green_circle: "🟢",
  yellow_circle: "🟡",
  red_circle: "🔴",
  orange_circle: "🟠",
  blue_circle: "🔵",
  white_circle: "⚪",
  black_circle: "⚫",
  fire: "🔥",
  star: "⭐",
  maple_leaf: "🍁",
  airplane: "✈️",
  white_check_mark: "✅",
  warning: "⚠️",
  rocket: "🚀",
  tada: "🎉",
  wave: "👋",
};

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

function safeThumb(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function formatIssueDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Phoenix",
  }).format(date);
}

export function slugify(value) {
  const text = String(value).replace(/<[^>]*>/g, " ");
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function safeSlug(value) {
  if (typeof value !== "string") return "";
  const slug = value.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  if (!SLUG.test(slug) || slug.length > 80) return "";
  return slug;
}

function assignSlugs(posts) {
  const used = new Set();
  for (const post of posts) {
    let slug = safeSlug(post.slug) || slugify(post.title) || "issue";
    let unique = slug;
    let n = 2;
    while (used.has(unique)) unique = `${slug}-${n++}`;
    used.add(unique);
    post.slug = unique;
  }
  return posts;
}

export function normalizePosts(posts) {
  if (!Array.isArray(posts)) return [];
  const usable = [];
  for (const post of posts) {
    if (!post || typeof post !== "object") continue;
    if (typeof post.id !== "string" || !POST_ID.test(post.id)) continue;
    const title = cleanText(post.title);
    if (!title) continue;
    const published = Date.parse(post.publish_date);
    if (Number.isNaN(published)) continue;
    usable.push({
      id: post.id,
      title,
      subtitle: cleanText(post.subtitle),
      publish_date: new Date(published).toISOString(),
      thumbnail_url: safeThumb(post.thumbnail_url),
      slug: safeSlug(post.slug),
    });
  }
  usable.sort((a, b) => Date.parse(b.publish_date) - Date.parse(a.publish_date));
  return assignSlugs(usable);
}

export function isPublicIssue(post, now = Date.now()) {
  const published = Date.parse(post && post.publish_date);
  if (Number.isNaN(published)) return false;
  return now - published > PUBLIC_ISSUE_AGE_MS;
}

function optionNow(options) {
  const now = options && options.now;
  return typeof now === "number" && Number.isFinite(now) ? now : Date.now();
}

export function issueHref(post, now = Date.now()) {
  if (isPublicIssue(post, now) && post.slug) return `/issue/${post.slug}/`;
  return "/issue/?id=" + encodeURIComponent(post.id);
}

function renderIssueItem(post, now) {
  const href = issueHref(post, now);
  const open = href.startsWith("/issue/") && !href.startsWith("/issue/?");
  const thumb = post.thumbnail_url
    ? `            <img class="issue-thumb" src="${escapeHtml(post.thumbnail_url)}" alt="" width="96" height="54" loading="lazy" decoding="async" />\n`
    : "";
  const subtitle = post.subtitle
    ? `              <span class="issue-sub">${escapeHtml(post.subtitle)}</span>\n`
    : "";
  const publicAttr = open ? ` data-public="true"` : "";
  return (
    `        <li class="issue">\n` +
    `          <a class="issue-link" href="${href}" data-id="${escapeHtml(post.id)}"${publicAttr}>\n` +
    thumb +
    `            <span class="issue-text">\n` +
    `              <span class="issue-date">${escapeHtml(formatIssueDate(post.publish_date))}</span>\n` +
    `              <span class="issue-title">${escapeHtml(post.title)}</span>\n` +
    subtitle +
    `            </span>\n` +
    `          </a>\n` +
    `        </li>`
  );
}

export function renderIssueListHtml(posts, options) {
  const now = optionNow(options);
  const usable = normalizePosts(posts);
  if (!usable.length) {
    return `        <li class="issue-empty">The first issue is on its way.</li>`;
  }
  return usable.map((post) => renderIssueItem(post, now)).join("\n");
}

export function issueListJsonLd(posts, options) {
  const now = optionNow(options);
  const usable = normalizePosts(posts);
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Past issues of Tarmac Time",
    numberOfItems: usable.length,
    itemListOrder: "https://schema.org/ItemListOrderDescending",
    itemListElement: usable.map((post, index) => {
      const open = isPublicIssue(post, now);
      const item = {
        "@type": "PublicationIssue",
        name: post.title,
        datePublished: post.publish_date,
        isAccessibleForFree: open,
        isPartOf: { "@id": `${SITE}/#newsletter` },
      };
      if (open) item.url = `${SITE}/issue/${post.slug}/`;
      if (post.subtitle) item.description = post.subtitle;
      return { "@type": "ListItem", position: index + 1, item };
    }),
  };
}

export function jsonForScript(value) {
  return JSON.stringify(value, null, 2).replace(/</g, "\\u003c");
}

function replaceMarked(html, start, end, inner) {
  const startAt = html.indexOf(start);
  const endAt = html.indexOf(end, startAt + start.length);
  if (startAt < 0 || endAt < 0) {
    throw new Error(`Missing markers ${start} … ${end}`);
  }
  return html.slice(0, startAt + start.length) + "\n" + inner + "\n        " + html.slice(endAt);
}

export function applyIssueMarkers(html, posts, options) {
  const start = "<!-- issues:start -->";
  const end = "<!-- issues:end -->";
  // The homepage no longer lists issues. The archive still does.
  if (!html.includes(start) && !html.includes(end)) return html;
  return replaceMarked(html, start, end, renderIssueListHtml(posts, options));
}

export function applyIssueJsonLd(html, posts, options) {
  const pattern =
    /(<script\s+type="application\/ld\+json"\s+id="issue-list-jsonld">)[\s\S]*?(<\/script>)/;
  if (!pattern.test(html)) {
    throw new Error("Missing issue list JSON-LD block.");
  }
  return html.replace(pattern, `$1\n${jsonForScript(issueListJsonLd(posts, options))}\n    $2`);
}

export function renderSitemap(posts, options) {
  const now = optionNow(options);
  const usable = normalizePosts(posts);
  const lastmod = usable.length ? usable[0].publish_date.slice(0, 10) : "";
  const lastmodTag = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : "";
  const open = usable.filter((post) => isPublicIssue(post, now));
  const issueUrls = open
    .map((post) => {
      const day = post.publish_date.slice(0, 10);
      return (
        `  <url>\n` +
        `    <loc>${SITE}/issue/${post.slug}/</loc>\n` +
        `    <lastmod>${day}</lastmod>\n` +
        `  </url>\n`
      );
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <url>\n` +
    `    <loc>${SITE}/</loc>${lastmodTag}\n` +
    `  </url>\n` +
    `  <url>\n` +
    `    <loc>${SITE}/archive/</loc>${lastmodTag}\n` +
    `  </url>\n` +
    issueUrls +
    `</urlset>\n`
  );
}

function findDiv(html, token, from = 0) {
  const lower = html.toLowerCase();
  let i = from;
  while (i < html.length) {
    const at = lower.indexOf(token, i);
    if (at < 0) return -1;
    const next = html[at + token.length];
    if (token === "</div>" || next === ">" || next === "/" || /\s/.test(next)) return at;
    i = at + token.length;
  }
  return -1;
}

function extractDivById(html, id) {
  const re = new RegExp(`<div\\b[^>]*\\bid=["']${id}["'][^>]*>`, "i");
  const match = re.exec(html);
  if (!match) return "";
  let i = match.index + match[0].length;
  let depth = 1;
  const start = i;
  while (i < html.length && depth > 0) {
    const open = findDiv(html, "<div", i);
    const close = findDiv(html, "</div>", i);
    if (close < 0) return "";
    if (open !== -1 && open < close) {
      depth += 1;
      i = open + 4;
    } else {
      depth -= 1;
      if (depth === 0) return html.slice(start, close);
      i = close + 6;
    }
  }
  return "";
}

export function extractIssueBody(html) {
  const source = String(html || "");
  const rss = extractDivById(source, "beehiiv__body");
  if (rss.trim()) return rss;
  const blocks = extractDivById(source, "content-blocks");
  if (blocks.trim()) return blocks;
  const body = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (body) return body[1];
  return source;
}

function stripElements(html, names) {
  let out = html;
  for (const name of names) {
    const paired = new RegExp(`<${name}\\b[^>]*>[\\s\\S]*?<\\/${name}>`, "gi");
    out = out.replace(paired, "");
    const lone = new RegExp(`<${name}\\b[^>]*\\/?>`, "gi");
    out = out.replace(lone, "");
  }
  return out;
}

function parseAttributes(source) {
  const attrs = [];
  const re = /([:@\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(source))) {
    attrs.push({
      name: match[1].toLowerCase(),
      value: match[2] ?? match[3] ?? match[4] ?? "",
    });
  }
  return attrs;
}

function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function rewriteHref(value, publicSlugs) {
  const href = decodeEntities(String(value || "")).trim();
  if (!href || href.startsWith("#")) return href;
  if (/^(javascript|vbscript|data):/i.test(href)) return "";
  if (/^mailto:[^\s<>"]+$/i.test(href)) return href;
  let absolute = href;
  if (/^www\./i.test(href)) absolute = "https://" + href;
  try {
    const url = new URL(absolute, SITE);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.hostname === "tarmactime.beehiiv.com") {
      const match = url.pathname.match(/^\/p\/([^/]+)\/?$/);
      const slug = match ? decodeURIComponent(match[1]).toLowerCase() : "";
      if (slug && publicSlugs.has(slug)) return `/issue/${slug}/`;
    }
    return url.toString();
  } catch {
    return "";
  }
}

function rewriteTags(html, publicSlugs) {
  return html.replace(/<\/?([a-zA-Z][\w:-]*)\b([^<>]*)\/?>/g, (full, rawName, rawAttrs) => {
    const name = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) return "";
    const closing = full.startsWith("</");
    const voidTag = name === "br" || name === "hr" || name === "img";
    if (closing) return voidTag ? "" : `</${name}>`;
    const attrs = parseAttributes(rawAttrs || "");
    const kept = [];
    if (name === "a") {
      const hrefAttr = attrs.find((attr) => attr.name === "href");
      const href = hrefAttr ? rewriteHref(hrefAttr.value, publicSlugs) : "";
      if (href) {
        kept.push(`href="${escapeHtml(href)}"`);
        if (/^https?:/i.test(href)) {
          kept.push('target="_blank"');
          kept.push('rel="noopener noreferrer"');
        }
      }
    } else if (name === "img") {
      const srcAttr = attrs.find((attr) => attr.name === "src");
      const src = srcAttr ? safeThumb(decodeEntities(srcAttr.value)) : "";
      if (!src) return "";
      const altAttr = attrs.find((attr) => attr.name === "alt");
      kept.push(`src="${escapeHtml(src)}"`);
      kept.push(`alt="${escapeHtml(altAttr ? altAttr.value : "")}"`);
    }
    const anchor = attrs.find((attr) => attr.name === "data-anchor-id");
    const idAttr = attrs.find((attr) => attr.name === "id");
    const id = safeAnchorId(anchor && anchor.value) || safeAnchorId(idAttr && idAttr.value);
    if (id) kept.push(`id="${escapeHtml(id)}"`);
    const attrText = kept.length ? " " + kept.join(" ") : "";
    if (voidTag) return `<${name}${attrText}>`;
    return `<${name}${attrText}>`;
  });
}

function safeAnchorId(value) {
  const id = String(value || "").trim();
  return SAFE_ID.test(id) ? id : "";
}

export function sanitizeIssueHtml(html, publicSlugs = new Set()) {
  let source = extractIssueBody(html);
  source = source.replace(/<!--[\s\S]*?-->/g, "");
  source = source.replace(/<span\b[^>]*data-type=["']emoji["'][^>]*>\s*<\/span>/gi, (tag) => {
    const name = /data-name=["']([^"']+)["']/i.exec(tag);
    return name && EMOJI[name[1]] ? EMOJI[name[1]] + " " : "";
  });
  source = stripElements(source, DROP_TAGS);
  source = rewriteTags(source, publicSlugs);
  return source.trim();
}

function plainText(html) {
  return String(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function metaDescription(post, bodyText) {
  const summary = post.subtitle || bodyText;
  if (!summary) {
    return "An issue of Tarmac Time, a business aviation news and pilot jobs newsletter.";
  }
  if (summary.length <= 160) return summary;
  const cut = summary.slice(0, 157).replace(/\s+\S*$/, "");
  return (cut || summary.slice(0, 157)) + "…";
}

function bodyFor(post, bodies) {
  if (!bodies) return "";
  const value = bodies instanceof Map ? bodies.get(post.id) : bodies[post.id];
  return typeof value === "string" ? value : "";
}

export function renderIssuePage(post, options = {}) {
  const publicSlugs = options.publicSlugs instanceof Set ? options.publicSlugs : new Set();
  const raw = typeof options.html === "string" ? options.html : "";
  const body = sanitizeIssueHtml(raw, publicSlugs);
  const description = metaDescription(post, plainText(body));
  const canonical = `${SITE}/issue/${post.slug}/`;
  const title = `${post.title} — Tarmac Time`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: post.title,
    description,
    datePublished: post.publish_date,
    author: {
      "@type": "Person",
      name: "Andrew Brecht",
    },
    publisher: {
      "@type": "Organization",
      name: "Tarmac Time",
      url: `${SITE}/`,
      logo: {
        "@type": "ImageObject",
        url: `${SITE}/favicon-512.png`,
        width: 512,
        height: 512,
      },
    },
    mainEntityOfPage: canonical,
    isAccessibleForFree: true,
    isPartOf: { "@id": `${SITE}/#newsletter` },
  };
  if (post.thumbnail_url) jsonLd.image = post.thumbnail_url;
  const subtitle = post.subtitle
    ? `\n        <p class="lede">${escapeHtml(post.subtitle)}</p>`
    : "";
  const hero = post.thumbnail_url
    ? `\n        <img class="issue-hero" src="${escapeHtml(post.thumbnail_url)}" alt="" width="1200" height="675" />`
    : "";
  return `<!DOCTYPE html>
<html lang="en" data-public-issue="true">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${canonical}" />
    <meta name="robots" content="index, follow" />
    <meta name="theme-color" content="#0B0B0B" />
    <meta name="color-scheme" content="dark" />

    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="/favicon-512.png" type="image/png" sizes="512x512" />
    <link rel="apple-touch-icon" href="/favicon-512.png" />

    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Tarmac Time" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${escapeHtml(post.thumbnail_url || `${SITE}/og-thumbnail-1200x630.png`)}" />
    <meta property="article:published_time" content="${escapeHtml(post.publish_date)}" />

    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(post.thumbnail_url || `${SITE}/og-thumbnail-1200x630.png`)}" />

    <script type="application/ld+json">
${jsonForScript(jsonLd)}
    </script>

    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;1,600&family=Outfit:wght@400;500&display=swap"
      rel="stylesheet"
    />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <a class="skip" href="#issue">Skip to the issue</a>

    <header class="wrap brand">
      <a class="brand-lockup" href="/" aria-label="Tarmac Time home">
        <img
          class="logo logo-stacked"
          src="/assets/logo-stacked.png"
          width="460"
          height="368"
          alt="Tarmac Time, business aviation careers"
        />
        <img
          class="logo logo-horizontal"
          src="/assets/logo-horizontal.png"
          width="894"
          height="250"
          alt="Tarmac Time, business aviation careers"
        />
      </a>
    </header>

    <main class="wrap issue-page" id="issue">
      <p class="issues-more"><a href="/archive/">All issues</a></p>
      <article>
        <p class="issue-kicker"><time datetime="${escapeHtml(post.publish_date)}">${escapeHtml(formatIssueDate(post.publish_date))}</time></p>
        <h1>${escapeHtml(post.title)}</h1>${subtitle}${hero}
        <div class="issue-body">
${body}
        </div>
      </article>

      <section class="signup" id="join" aria-labelledby="join-title">
        <h2 id="join-title">Get the next issue</h2>
        <p class="lede">This issue is open. Join the list and the next one comes to you.</p>
        <form id="join-form" class="join-form" method="post" novalidate>
          <div class="hp" aria-hidden="true">
            <label for="company">Company</label>
            <input id="company" name="company" type="text" tabindex="-1" autocomplete="off" value="" />
          </div>
          <div class="join-fields">
            <div class="field">
              <label for="first-name">First name</label>
              <input id="first-name" name="first_name" type="text" autocomplete="given-name" maxlength="80" />
            </div>
            <div class="field">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" autocomplete="email" inputmode="email" spellcheck="false" maxlength="254" required />
            </div>
            <button type="submit">Join the list</button>
          </div>
          <p id="join-status" class="form-status" tabindex="-1" hidden></p>
        </form>
      </section>
    </main>

    <footer class="wrap">
      <p class="credit">© 2026 Tarmac Time</p>
    </footer>
    <script src="/join.js" defer></script>
  </body>
</html>
`;
}

export function renderPublicFiles(indexHtml, archiveHtml, posts, options = {}) {
  const now = optionNow(options);
  const usable = normalizePosts(posts);
  const open = usable.filter((post) => isPublicIssue(post, now));
  const missing = open.filter((post) => !bodyFor(post, options.bodies).trim());
  if (missing.length && options.requireBodies !== false) {
    throw new Error(
      "Missing issue content for " + missing.map((post) => post.id).join(", ")
    );
  }
  const publicSlugs = new Set(open.map((post) => post.slug));
  const pages = open
    .filter((post) => bodyFor(post, options.bodies).trim())
    .map((post) => ({
      id: post.id,
      slug: post.slug,
      html: renderIssuePage(post, {
        html: bodyFor(post, options.bodies),
        publicSlugs,
      }),
    }));
  const view = { now };
  return {
    indexHtml: applyIssueJsonLd(applyIssueMarkers(indexHtml, posts, view), posts, view),
    archiveHtml: applyIssueJsonLd(applyIssueMarkers(archiveHtml, posts, view), posts, view),
    sitemap: renderSitemap(posts, view),
    pages,
  };
}

export async function fetchIssueHtml(postId, { apiKey, publicationId, fetchImpl = fetch }) {
  const url =
    "https://api.beehiiv.com/v2/publications/" +
    encodeURIComponent(publicationId) +
    "/posts/" +
    encodeURIComponent(postId) +
    "?expand%5B%5D=free_rss_content";
  let response;
  for (let attempt = 0; attempt < 4; attempt++) {
    response = await fetchImpl(url, {
      headers: {
        Authorization: "Bearer " + apiKey,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!response || response.status !== 202) break;
    const retryAfter = Number(response.headers.get("retry-after")) || 2;
    await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfter, 15) * 1000));
  }
  if (!response || !response.ok) {
    throw new Error(
      "Issue content request failed for " + postId + " with status " + (response && response.status)
    );
  }
  const payload = await response.json();
  const rss =
    payload &&
    payload.data &&
    payload.data.content &&
    payload.data.content.free &&
    payload.data.content.free.rss;
  if (typeof rss !== "string" || !rss.trim()) {
    throw new Error("Issue " + postId + " did not include RSS content.");
  }
  return rss;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

async function loadBodies(openPosts) {
  if (process.env.ISSUE_BODIES_JSON) {
    const raw = JSON.parse(await readFile(process.env.ISSUE_BODIES_JSON, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("ISSUE_BODIES_JSON was not an object of post id to HTML.");
    }
    return raw;
  }
  const apiKey = (process.env.BEEHIIV_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error(
      "BEEHIIV_API_KEY is not set. The public /posts list has titles only. " +
        "Full issue HTML comes from the beehiiv API (expand free_rss_content). " +
        "Add BEEHIIV_API_KEY as a repository Actions secret — the same key the signup worker uses."
    );
  }
  const publicationId = (process.env.BEEHIIV_PUBLICATION_ID || "").trim() || DEFAULT_PUBLICATION_ID;
  if (!/^pub_[0-9a-f-]{36}$/i.test(publicationId)) {
    throw new Error("BEEHIIV_PUBLICATION_ID is not a publication id.");
  }
  const bodies = {};
  await mapLimit(openPosts, 3, async (post) => {
    bodies[post.id] = await fetchIssueHtml(post.id, { apiKey, publicationId });
  });
  return bodies;
}

async function removeStaleIssues(issueRoot, keepSlugs) {
  let entries = [];
  try {
    entries = await readdir(issueRoot, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || keepSlugs.has(entry.name)) continue;
    const dir = path.join(issueRoot, entry.name);
    const indexPath = path.join(dir, "index.html");
    let html = "";
    try {
      html = await readFile(indexPath, "utf8");
    } catch {
      continue;
    }
    if (!html.includes('data-public-issue="true"')) continue;
    await rm(dir, { recursive: true, force: true });
  }
}

async function loadPosts(root) {
  try {
    const response = await fetch(POSTS_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("status " + response.status);
    const data = await response.json();
    if (!data || data.ok !== true || !Array.isArray(data.posts)) {
      throw new Error("Posts list payload was not a public issue list.");
    }
    return data.posts;
  } catch (error) {
    const { loadOfflinePosts } = await import("./generate-site.mjs");
    const posts = await loadOfflinePosts(root);
    if (!posts.length) throw error;
    console.warn("Using the committed issue list because the public /posts request failed.");
    return posts;
  }
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const posts = await loadPosts(root);
  // Keep the committed fallback list current now that /archive/ no longer stores it.
  if (Array.isArray(posts) && posts.length) {
    
    await writeFile(path.join(root, "data", "posts.json"), JSON.stringify(posts, null, 2) + "\n");
  }
  const now = Date.now();
  const usable = normalizePosts(posts);
  const open = usable.filter((post) => isPublicIssue(post, now));
  let bodies = {};
  const apiKey = (process.env.BEEHIIV_API_KEY || "").trim();
  if (open.length && (apiKey || process.env.ISSUE_BODIES_JSON)) {
    bodies = await loadBodies(open);
  } else if (open.length) {
    const { loadOfflineBodies } = await import("./generate-site.mjs");
    bodies = await loadOfflineBodies(root, open);
    console.warn("Rebuilding public issues from committed HTML because BEEHIIV_API_KEY is not set.");
  }

  const { generateSite } = await import("./generate-site.mjs");
  const result = await generateSite(root, posts, bodies, now, {
    checkLinks: process.env.CHECK_LINKS === "1",
  });

  const gated = usable.length - result.open;
  console.log(
    `Parsed ${result.open} public ${result.open === 1 ? "issue" : "issues"}, ` +
      `${result.jobs} open postings, ${result.removed} taken down, ${result.operators} operators, and left ${gated} recent ${gated === 1 ? "issue" : "issues"} gated.`
  );
  if (result.unbanded.length) {
    // An annotation on the Actions run. These jobs are on /jobs/ but on no time-band page.
    console.warn(`::warning::No minimum hours found, so no time band, for: ${result.unbanded.join(", ")}`);
  }
  if (result.unreadable.length) {
    console.warn(`No jobs could be read from: ${result.unreadable.join(", ")}`);
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, `unreadable=${result.unreadable.join(" ")}\n`);
    }
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry && entry === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}
