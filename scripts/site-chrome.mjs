import { escapeHtml, jsonForScript } from "./html-utils.mjs";

export const SITE = "https://tarmactime.com";
export const OG_IMAGE = `${SITE}/og-thumbnail-1200x630.png`;

export const FONT_LINKS = `    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;1,600&family=Outfit:wght@400;500&display=swap"
      rel="stylesheet"
    />`;

export function faviconLinks(prefix = "/") {
  const root = prefix === "/" ? "/" : prefix;
  return `    <link rel="icon" href="${root}favicon.ico" sizes="32x32" />
    <link rel="icon" href="${root}favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="icon" href="${root}favicon-512.png" type="image/png" sizes="512x512" />
    <link rel="apple-touch-icon" href="${root}favicon-512.png" />`;
}

export function headerHtml({ current = "" } = {}) {
  const item = (href, label, key) =>
    `<a href="${href}"${current === key ? ' aria-current="page"' : ""}>${label}</a>`;
  const contract = `<a class="nav-soon" href="/contract-jobs/"${current === "contract" ? ' aria-current="page"' : ""}>Contract Jobs <span>Soon</span></a>`;
  return `    <a class="skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <a class="nav-brand" href="/" aria-label="Tarmac Time home">
          <img class="nav-mark" src="/assets/logo-mark.svg" width="44" height="44" alt="" />
          <span class="nav-wordmark">Tarmac Time</span>
        </a>
        <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
        <nav class="site-nav" id="site-nav" aria-label="Primary">
          ${item("/jobs/", "Jobs", "jobs")}
          ${contract}
          ${item("/archive/", "Issues", "issues")}
          ${item("/operators/", "Operators", "operators")}
          ${item("/time-bands/", "Time Bands", "bands")}
          ${item("/criteria/", "Criteria", "criteria")}
          ${item("/#join", "Subscribe", "subscribe")}
        </nav>
      </div>
    </header>`;
}

export function footerHtml() {
  return `    <footer class="site-footer">
      <div class="site-footer-inner">
        <a class="footer-lockup" href="/" aria-label="Tarmac Time home">
          <img src="/assets/logo-horizontal.svg" width="360" height="108" alt="Tarmac Time, business aviation careers" />
        </a>
        <nav class="footer-links" aria-label="Footer">
          <a href="/jobs/">Jobs</a>
          <a class="nav-soon" href="/contract-jobs/">Contract Jobs <span>Soon</span></a>
          <a href="/archive/">Issues</a>
          <a href="/operators/">Operators</a>
          <a href="/time-bands/">Time bands</a>
          <a href="/criteria/">Criteria</a>
          <a href="/aircraft/">Aircraft</a>
          <a href="/resources/low-time-business-aviation/">Low-time guide</a>
          <a href="/salaries/">Disclosed pay</a>
          <a href="https://www.instagram.com/tarmac.time/" target="_blank" rel="noopener noreferrer">@tarmac.time</a>
        </nav>
        <p class="credit">© 2026 Tarmac Time</p>
      </div>
    </footer>`;
}

export function signupHtml({ title = "Join the list", lede = "New issues arrive every other week. Named employers, direct Sourced links, and jobs sorted by time." } = {}) {
  return `      <section class="signup" id="join" aria-labelledby="join-title">
        <h2 id="join-title">${escapeHtml(title)}</h2>
        <p class="lede">${escapeHtml(lede)}</p>
        <form id="join-form" class="join-form" method="post" novalidate>
          <div class="hp" aria-hidden="true">
            <label for="company">Company</label>
            <input id="company" name="company" type="text" tabindex="-1" autocomplete="off" value="" />
          </div>
          <div class="join-fields">
            <div class="field">
              <label for="first-name">First name <span>Optional</span></label>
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
      </section>`;
}

export function pageHtml({
  title,
  description,
  canonical,
  robots = "index, follow",
  ogType = "website",
  jsonLd = [],
  current = "",
  bodyClass = "",
  main,
  extraScripts = [],
  includeJoin = true,
  includeGate = false,
}) {
  const ld = jsonLd
    .map((block, index) => {
      const id = block && block._id ? ` id="${block._id}"` : "";
      const data = { ...block };
      delete data._id;
      return `    <script type="application/ld+json"${id}>\n${jsonForScript(data)}\n    </script>`;
    })
    .join("\n");
  const scripts = [
    includeGate ? '    <script src="/gate.js" defer></script>' : "",
    includeJoin ? '    <script src="/join.js" defer></script>' : "",
    '    <script src="/nav.js" defer></script>',
    ...extraScripts.map((src) => `    <script src="${src}" defer></script>`),
  ]
    .filter(Boolean)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta name="robots" content="${escapeHtml(robots)}" />
    <meta name="theme-color" content="#0B0B0B" />
    <meta name="color-scheme" content="dark" />
${faviconLinks("/")}
    <meta property="og:type" content="${escapeHtml(ogType)}" />
    <meta property="og:site_name" content="Tarmac Time" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Tarmac Time, business aviation careers" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
${ld}
${FONT_LINKS}
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body${bodyClass ? ` class="${bodyClass}"` : ""}>
${headerHtml({ current })}
    <main id="main">
${main}
    </main>
${footerHtml()}
${scripts}
  </body>
</html>
`;
}

export function breadcrumbLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
