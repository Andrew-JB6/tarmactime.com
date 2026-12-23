import assert from "node:assert/strict";
import test from "node:test";
import {
  applyIssueJsonLd,
  applyIssueMarkers,
  escapeHtml,
  extractIssueBody,
  fetchIssueHtml,
  formatIssueDate,
  isPublicIssue,
  normalizePosts,
  PUBLIC_ISSUE_AGE_MS,
  renderPublicFiles,
  renderSitemap,
  sanitizeIssueHtml,
} from "./build-public-pages.mjs";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");

const POSTS = [
  {
    id: "post_3f5f31c3-e5b5-4055-aa33-3e8bc8cc4ae1",
    title: "Happy Thanksgiving from Tarmac Time",
    subtitle: "Roles for pilots & crew",
    publish_date: "2026-11-24T16:00:00.000Z",
    thumbnail_url: "https://example.com/thanks.png?t=1",
    web_url: "https://tarmactime.beehiiv.com/p/happy-thanksgiving-from-tarmac-time",
    html: "<p>Gated body that must stay off the public page.</p>",
  },
  {
    id: "not-a-post",
    title: "Skip me",
    publish_date: "2026-11-25T16:00:00.000Z",
  },
  {
    id: "post_319ebd95-7021-461d-9516-2b80da606c03",
    title: 'Welcome <script>alert("x")</script>',
    subtitle: "",
    publish_date: "2026-05-22T01:27:40.000Z",
    thumbnail_url: "javascript:alert(1)",
    slug: "welcome-to-tarmac-time",
    html: "<p>Welcome aboard.</p>",
  },
];

const PAGE = `<!DOCTYPE html>
<html>
  <head>
    <title>Keep me</title>
    <script type="application/ld+json" id="issue-list-jsonld">
    </script>
  </head>
  <body>
    <form id="join-form"></form>
    <ol id="issue-list">
        <!-- issues:start -->
        <li class="issue-empty">Loading issues…</li>
        <!-- issues:end -->
    </ol>
  </body>
</html>
`;

test("formats issue dates in Phoenix time", () => {
  assert.equal(formatIssueDate("2026-11-24T16:00:00.000Z"), "Nov 24, 2026");
  assert.equal(formatIssueDate("not-a-date"), "");
});

test("escapes text that could break HTML", () => {
  assert.equal(escapeHtml(`a & b <c> "d"`), "a &amp; b &lt;c&gt; &quot;d&quot;");
});

test("keeps only safe public fields and drops gated bodies", () => {
  const posts = normalizePosts(POSTS);
  assert.deepEqual(
    posts.map((post) => post.id),
    [
      "post_3f5f31c3-e5b5-4055-aa33-3e8bc8cc4ae1",
      "post_319ebd95-7021-461d-9516-2b80da606c03",
    ]
  );
  assert.equal("html" in posts[0], false);
  assert.equal("web_url" in posts[0], false);
  assert.equal(posts[1].thumbnail_url, "");
});

test("writes titles into the initial HTML without touching the signup form", () => {
  const html = applyIssueMarkers(PAGE, POSTS, { now: NOW });
  assert.match(html, /Happy Thanksgiving from Tarmac Time/);
  assert.match(html, /Nov 24, 2026/);
  assert.match(html, /Roles for pilots &amp; crew/);
  assert.match(html, /href="\/issue\/\?id=post_3f5f31c3-e5b5-4055-aa33-3e8bc8cc4ae1"/);
  assert.match(html, /href="\/issue\/welcome-to-tarmac-time\/"/);
  assert.match(html, /data-public="true"/);
  assert.match(html, /Welcome &lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /Gated body/);
  assert.doesNotMatch(html, /beehiiv\.com/);
  assert.doesNotMatch(html, /javascript:alert/);
  assert.doesNotMatch(html, /Loading issues/);
  assert.match(html, /<form id="join-form"><\/form>/);
  assert.match(html, /<title>Keep me<\/title>/);
  assert.equal(applyIssueMarkers(html, POSTS, { now: NOW }), html);
});

test("adds publication issues as JSON-LD and a sitemap of indexable pages", () => {
  const html = applyIssueJsonLd(PAGE, POSTS, { now: NOW });
  const json = JSON.parse(html.match(/<script[^>]*id="issue-list-jsonld">([\s\S]*?)<\/script>/)[1]);
  assert.equal(json["@type"], "ItemList");
  assert.equal(json.numberOfItems, 2);
  assert.equal(json.itemListElement[0].item["@type"], "PublicationIssue");
  assert.equal(json.itemListElement[0].item.isAccessibleForFree, false);
  assert.equal(json.itemListElement[0].item.url, undefined);
  assert.equal(json.itemListElement[0].item.name, "Happy Thanksgiving from Tarmac Time");
  assert.equal(json.itemListElement[1].item.isAccessibleForFree, true);
  assert.equal(json.itemListElement[1].item.url, "https://tarmactime.com/issue/welcome-to-tarmac-time/");
  assert.doesNotMatch(html, /Gated body/);
  assert.doesNotMatch(html, /Welcome aboard/);

  const rendered = renderPublicFiles(PAGE, PAGE, POSTS, {
    now: NOW,
    bodies: {
      "post_319ebd95-7021-461d-9516-2b80da606c03":
        '<p>Welcome aboard.</p><script>alert(1)</script><a href="https://tarmactime.beehiiv.com/p/tarmac-time-criteria?utm=1">criteria</a>',
    },
  });
  assert.match(rendered.sitemap, /<loc>https:\/\/tarmactime\.com\/<\/loc>/);
  assert.match(rendered.sitemap, /<loc>https:\/\/tarmactime\.com\/archive\/<\/loc>/);
  assert.match(rendered.sitemap, /<lastmod>2026-11-24<\/lastmod>/);
  assert.match(rendered.sitemap, /<loc>https:\/\/tarmactime\.com\/issue\/welcome-to-tarmac-time\/<\/loc>/);
  assert.match(rendered.sitemap, /<lastmod>2026-05-22<\/lastmod>/);
  assert.doesNotMatch(rendered.sitemap, /\/issue\/\?/);
  assert.doesNotMatch(rendered.sitemap, /\/latest\//);
  assert.match(rendered.indexHtml, /id="join-form"/);
  assert.match(rendered.archiveHtml, /Happy Thanksgiving from Tarmac Time/);
  const homeWithoutList = PAGE.replace(/<ol id="issue-list">[\s\S]*?<\/ol>/, '<section id="join"><form id="join-form"></form></section>');
  const skipped = renderPublicFiles(homeWithoutList, PAGE, POSTS, {
    now: NOW,
    bodies: {
      "post_319ebd95-7021-461d-9516-2b80da606c03": "<p>Welcome aboard.</p>",
    },
  });
  assert.equal(skipped.indexHtml.includes("issues:start"), false);
  assert.match(skipped.indexHtml, /id="join-form"/);
  assert.match(skipped.archiveHtml, /Happy Thanksgiving from Tarmac Time/);
  assert.match(skipped.archiveHtml, /id="issue-list-jsonld"/);
  assert.doesNotMatch(rendered.indexHtml, /Welcome aboard/);
  assert.equal(rendered.pages.length, 1);
  assert.match(rendered.pages[0].html, /Welcome aboard/);
  assert.doesNotMatch(rendered.pages[0].html, /alert\(1\)/);
  assert.doesNotMatch(rendered.pages[0].html, /noindex/);
  assert.match(rendered.pages[0].html, /<meta name="robots" content="index, follow"/);
  assert.match(rendered.pages[0].html, /rel="canonical" href="https:\/\/tarmactime\.com\/issue\/welcome-to-tarmac-time\/"/);
  assert.match(rendered.pages[0].html, /"@type": "NewsArticle"/);
  assert.match(rendered.pages[0].html, /"headline": "Welcome /);
  assert.match(rendered.pages[0].html, /"name": "Andrew Brecht"/);
  assert.match(rendered.pages[0].html, /"name": "Tarmac Time"/);
  assert.match(rendered.pages[0].html, /id="join-form"/);
  assert.match(rendered.pages[0].html, /© 2026 Tarmac Time/);
  assert.equal(rendered.pages[0].html.toLowerCase().includes(["andrew", "brecht.com"].join("")), false);
  assert.match(rendered.pages[0].html, /tarmactime\.beehiiv\.com\/p\/tarmac-time-criteria/);
});

test("sitemap omits lastmod when there are no issues", () => {
  const xml = renderSitemap([]);
  assert.match(xml, /tarmactime\.com\/archive\//);
  assert.doesNotMatch(xml, /lastmod/);
});

test("an issue becomes public only after more than 30 days", () => {
  const published = "2026-05-22T01:27:40.000Z";
  const post = { publish_date: published };
  const at = Date.parse(published);
  assert.equal(isPublicIssue(post, at + PUBLIC_ISSUE_AGE_MS), false);
  assert.equal(isPublicIssue(post, at + PUBLIC_ISSUE_AGE_MS + 1), true);
  const xml = renderSitemap(POSTS, { now: at + PUBLIC_ISSUE_AGE_MS });
  assert.doesNotMatch(xml, /\/issue\//);
});

test("keeps the article body and drops scripts and unsafe links", () => {
  const rss = '<div id="beehiiv__body"><p>Jobs</p><div><p>Inner</p></div></div><p>Unsubscribe</p>';
  assert.equal(extractIssueBody(rss), "<p>Jobs</p><div><p>Inner</p></div>");
  const clean = sanitizeIssueHtml(
    '<p>Hello</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><span data-type="emoji" data-name="fire"></span><a href="www.linkedin.com/in/andrewjbrecht">in</a><a href="https://tarmactime.beehiiv.com/p/tarmac-time-criteria?utm=1">criteria</a>',
    new Set(["tarmac-time-criteria"])
  );
  assert.match(clean, /Hello/);
  assert.match(clean, /🔥/);
  assert.match(clean, /href="https:\/\/www\.linkedin\.com\/in\/andrewjbrecht"/);
  assert.match(clean, /href="\/issue\/tarmac-time-criteria\/"/);
  assert.doesNotMatch(clean, /<script/);
  assert.doesNotMatch(clean, /javascript:/);
  const linked = sanitizeIssueHtml('<a href="https://example.com/a?x=1&amp;y=2">go</a>');
  assert.match(linked, /href="https:\/\/example.com\/a\?x=1&amp;y=2"/);
  assert.doesNotMatch(linked, /&amp;amp;/);
});

test("reads RSS html from the beehiiv post payload", async () => {
  let seen = "";
  const html = await fetchIssueHtml("post_319ebd95-7021-461d-9516-2b80da606c03", {
    apiKey: "test-key",
    publicationId: "pub_90708af4-4ca0-4fe3-a057-1d9707d0aa06",
    fetchImpl: async (url, init) => {
      seen = url;
      assert.equal(init.headers.Authorization, "Bearer test-key");
      return {
        ok: true,
        status: 200,
        headers: { get() { return null; } },
        json: async () => ({ data: { content: { free: { rss: "<div id=\"beehiiv__body\"><p>Hi</p></div>" } } } }),
      };
    },
  });
  assert.match(seen, /expand(?:%5B%5D|\[])=free_rss_content/);
  assert.match(html, /beehiiv__body/);
});
