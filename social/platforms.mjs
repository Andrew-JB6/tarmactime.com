// Talks to Instagram (through Composio or the Instagram Graph API) and X.
// Every function takes a fetch implementation so the tests never reach a network.

import { createHmac, randomBytes } from "node:crypto";

export const INSTAGRAM_USERNAME = "tarmac.time";
export const X_USERNAME = "TarmacTime";
const COMPOSIO_API = "https://backend.composio.dev/api/v3.1/tools/execute";
const INSTAGRAM_API = "https://graph.instagram.com/v27.0";
const X_API = "https://api.x.com/2";
const TIMEOUT = 120000;

const X_SECRETS = ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET"];

function missing(env, names) {
  return names.filter((name) => !String(env[name] || "").trim());
}

// Which route each platform would use, or why it is skipped.
export function platformStatus(env) {
  const composio = missing(env, ["COMPOSIO_API_KEY", "COMPOSIO_USER_ID"]);
  const graph = missing(env, ["IG_USER_ID", "IG_ACCESS_TOKEN"]);
  const x = missing(env, X_SECRETS);
  let instagram;
  if (!composio.length) instagram = { ready: true, via: "composio" };
  else if (!graph.length) instagram = { ready: true, via: "graph" };
  else {
    instagram = {
      ready: false,
      reason: `missing ${composio.join(", ")} (or, for the Graph API, ${graph.join(", ")})`,
    };
  }
  return {
    instagram,
    x: x.length ? { ready: false, reason: `missing ${x.join(", ")}` } : { ready: true, via: "api" },
  };
}

export function readyPlatforms(env) {
  return Object.entries(platformStatus(env))
    .filter(([, status]) => status.ready)
    .map(([name]) => name);
}

export function xIncludesUrl(env) {
  return /^(1|true|yes)$/i.test(String(env.X_INCLUDE_URL || "").trim());
}

// `unconfirmed` marks a publish call that may have gone through. It is never retried by itself.
export class PublishError extends Error {
  constructor(message, { unconfirmed = false } = {}) {
    super(message);
    this.unconfirmed = unconfirmed;
  }
}

async function request(fetchImpl, label, url, options, { publishes = false } = {}) {
  let response;
  let text;
  try {
    response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(TIMEOUT) });
    text = await response.text();
  } catch (error) {
    throw new PublishError(`${label}: ${error.message}`, { unconfirmed: publishes });
  }
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Reported below.
  }
  if (!response.ok || !body) {
    throw new PublishError(`${label}: HTTP ${response.status} ${text.slice(0, 400)}`, {
      unconfirmed: publishes && (response.ok || response.status >= 500),
    });
  }
  return body;
}

const jsonPost = (headers, body) => ({
  method: "POST",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function requireId(value, label, unconfirmed = false) {
  if (!value) throw new PublishError(`${label}: no id in the response`, { unconfirmed });
  return String(value);
}

// ---- Instagram ----

function composioClient(env, fetchImpl) {
  const run = async (slug, args, options = {}) => {
    const body = await request(
      fetchImpl,
      `Composio ${slug}`,
      `${COMPOSIO_API}/${slug}`,
      jsonPost({ "x-api-key": env.COMPOSIO_API_KEY.trim() }, { user_id: env.COMPOSIO_USER_ID.trim(), arguments: args }),
      options
    );
    if (body.successful !== true) {
      const reason = typeof body.error === "string" ? body.error : JSON.stringify(body.error);
      throw new PublishError(`Composio ${slug}: ${String(reason).slice(0, 400)}`, {
        unconfirmed: Boolean(options.publishes) && /time[d ]*out|unexpected|\b5\d\d\b/i.test(reason),
      });
    }
    // Some Composio tools nest the provider's reply one level deeper.
    return body.data?.data && !Array.isArray(body.data.data) ? body.data.data : body.data || {};
  };
  return {
    async account() {
      const info = await run("INSTAGRAM_GET_USER_INFO", { ig_user_id: "me", fields: "id,user_id,username" });
      return { id: info.id || info.user_id, username: info.username };
    },
    createContainer: (id, image_url, caption) =>
      run("INSTAGRAM_POST_IG_USER_MEDIA", { ig_user_id: id, image_url, caption }),
    // Composio waits for the container to finish processing before it publishes.
    publish: (id, creation_id) =>
      run("INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", { ig_user_id: id, creation_id, max_wait_seconds: 60 }, { publishes: true }),
    media: (ig_media_id) => run("INSTAGRAM_GET_IG_MEDIA", { ig_media_id, fields: "id,permalink,caption" }),
  };
}

function graphClient(env, fetchImpl, sleep) {
  const headers = { Authorization: `Bearer ${env.IG_ACCESS_TOKEN.trim()}` };
  const get = (label, path) => request(fetchImpl, label, `${INSTAGRAM_API}/${path}`, { headers });
  const userId = env.IG_USER_ID.trim();
  return {
    async account() {
      const info = await get("Instagram account", "me?fields=user_id,username");
      return { id: userId, username: info.username };
    },
    createContainer: (id, image_url, caption) =>
      request(fetchImpl, "Instagram container", `${INSTAGRAM_API}/${id}/media`, jsonPost(headers, { image_url, caption })),
    async publish(id, creation_id) {
      for (let attempt = 0; ; attempt += 1) {
        const { status_code: status } = await get("Instagram container status", `${creation_id}?fields=status_code`);
        if (status === "FINISHED") break;
        if (status !== "IN_PROGRESS" || attempt >= 20) {
          throw new PublishError(`Instagram container did not finish: ${status}`);
        }
        await sleep(5000);
      }
      return request(
        fetchImpl,
        "Instagram publish",
        `${INSTAGRAM_API}/${id}/media_publish`,
        jsonPost(headers, { creation_id }),
        { publishes: true }
      );
    },
    media: (id) => get("Instagram post", `${id}?fields=id,permalink,caption`),
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function instagramClient(env, fetchImpl, sleep) {
  return platformStatus(env).instagram.via === "composio"
    ? composioClient(env, fetchImpl)
    : graphClient(env, fetchImpl, sleep);
}

// Read-only. Also the guard against posting to another connected account.
export async function checkInstagram(env, { fetchImpl = fetch, sleep = wait } = {}) {
  const account = await instagramClient(env, fetchImpl, sleep).account();
  if (String(account.username || "").toLowerCase() !== INSTAGRAM_USERNAME) {
    throw new PublishError(`Instagram is connected to "${account.username || "unknown"}", not "${INSTAGRAM_USERNAME}"`);
  }
  requireId(account.id, "Instagram account");
  return account;
}

export async function publishInstagram({ env, imageUrl, caption, fetchImpl = fetch, sleep = wait, log = console.log }) {
  const client = instagramClient(env, fetchImpl, sleep);
  const account = await checkInstagram(env, { fetchImpl, sleep });
  const container = await client.createContainer(account.id, imageUrl, caption);
  const published = await client.publish(account.id, requireId(container.id, "Instagram container"));
  const id = requireId(published.id, "Instagram publish", true);
  let url = "";
  // The post is already live, so a failed lookup must not turn it into a failure.
  try {
    const media = await client.media(id);
    url = media.permalink || "";
    if (typeof media.caption === "string" && media.caption.trim() !== caption.trim()) {
      log("::warning::Instagram's caption differs from the one sent. Check the live post.");
    }
  } catch (error) {
    log(`Instagram posted, but its link could not be read: ${error.message}`);
  }
  return { id, url };
}

// ---- X ----

const encode = (value) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

// OAuth 1.0a user context. JSON bodies are not part of the signature.
export function oauthHeader(
  { method, url, env },
  { nonce = randomBytes(16).toString("hex"), timestamp = Math.floor(Date.now() / 1000) } = {}
) {
  const target = new URL(url);
  const oauth = {
    oauth_consumer_key: env.X_API_KEY.trim(),
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(timestamp),
    oauth_token: env.X_ACCESS_TOKEN.trim(),
    oauth_version: "1.0",
  };
  const params = [...Object.entries(oauth), ...target.searchParams]
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .sort()
    .join("&");
  const base = [method.toUpperCase(), encode(`${target.origin}${target.pathname}`), encode(params)].join("&");
  const key = `${encode(env.X_API_SECRET.trim())}&${encode(env.X_ACCESS_SECRET.trim())}`;
  oauth.oauth_signature = createHmac("sha1", key).update(base).digest("base64");
  return `OAuth ${Object.entries(oauth)
    .map(([name, value]) => `${encode(name)}="${encode(value)}"`)
    .join(", ")}`;
}

// Read-only. X bills one user read ($0.01), so only a dry run calls this.
export async function checkX(env, { fetchImpl = fetch } = {}) {
  const url = `${X_API}/users/me`;
  const body = await request(fetchImpl, "X account", url, {
    headers: { Authorization: oauthHeader({ method: "GET", url, env }) },
  });
  const username = body.data?.username;
  if (String(username || "").toLowerCase() !== X_USERNAME.toLowerCase()) {
    throw new PublishError(`X keys belong to "${username || "unknown"}", not "${X_USERNAME}"`);
  }
  return { id: body.data.id, username };
}

export async function publishX({ env, image, caption, fetchImpl = fetch }) {
  const post = (label, url, body, options) =>
    request(fetchImpl, label, url, jsonPost({ Authorization: oauthHeader({ method: "POST", url, env }) }, body), options);
  const media = await post("X image upload", `${X_API}/media/upload`, {
    media: Buffer.from(image).toString("base64"),
    media_category: "tweet_image",
  });
  const mediaId = requireId(media.data?.id, "X image upload");
  const tweet = await post(
    "X post",
    `${X_API}/tweets`,
    { text: caption, media: { media_ids: [mediaId] } },
    { publishes: true }
  );
  const id = requireId(tweet.data?.id, "X post", true);
  return { id, url: `https://x.com/${X_USERNAME}/status/${id}` };
}
