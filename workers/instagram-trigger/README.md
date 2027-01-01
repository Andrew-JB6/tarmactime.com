# Instagram publish trigger

Cloudflare Worker that starts **Publish daily Instagram post** on a clock GitHub does not control. GitHub's own schedule stays in `.github/workflows/social-publish.yml` as a backup, a few minutes off the hour.

This Worker is separate from `tarmactime-signup`. Deploy it from this folder only. Do not change the signup Worker.

| Cron (UTC) | Arizona time | What it does |
| --- | --- | --- |
| `0 18 * * *` | 11:00 AM | Dispatches `social-publish.yml` on `main` with `dry_run: false` |
| `30 19 * * *` | 12:30 PM | If no live run succeeded today (Arizona date), dispatches once more |

A dry run does not count as today's post. If a live run is still queued or in progress, the backup waits. The workflow itself still refuses a second post on the same Arizona date (`postedToday()` in `social/publish.mjs`).

The Worker has no public `workers.dev` URL. Cron is the only trigger.

## Create the GitHub token

Use a fine-grained personal access token scoped to this repository only.

1. Open [GitHub fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. Name it something like `tarmactime-instagram-trigger`.
3. Set an expiration. Put a reminder to rotate it before it expires.
4. Resource owner: `Andrew-JB6`.
5. Repository access: **Only select repositories** → `Andrew-JB6/tarmactime.com`.
6. Repository permissions: **Actions** → **Read and write**. Leave every other permission at No access. Metadata read is included automatically.
7. Generate the token and copy it once. Do not paste it into the repo, a commit, or chat.

Classic tokens with the `repo` scope also work, but they can reach every repository the account can see. Prefer the fine-grained token.

## Deploy

From this folder, with Wrangler logged into Cloudflare account `f6483cc9b001be5402cf04cb82b4ed61`:

```bash
cd workers/instagram-trigger
npx wrangler secret put GH_DISPATCH_TOKEN
npx wrangler deploy
```

`wrangler secret put` asks for the token value. Cron Trigger changes can take up to 15 minutes to start firing.

Confirm in the Cloudflare dashboard: Workers & Pages → `tarmactime-instagram-trigger` → Settings → Triggers. You should see both crons. Leave `tarmactime-signup` unchanged.

## Test

Unit tests (mocked GitHub, no network):

```bash
node --test workers/instagram-trigger/test/*.js
```

Local Cron Trigger, without posting:

```bash
cd workers/instagram-trigger
npx wrangler dev --test-scheduled
```

In another terminal, fire the 11:00 AM handler. Current Wrangler serves the scheduled route at `/cdn-cgi/local/scheduled`. Older Wrangler used `/__scheduled`.

```bash
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=0+18+*+*+*"
curl "http://localhost:8787/__scheduled?cron=0+18+*+*+*"
```

Backup check:

```bash
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=30+19+*+*+*"
```

A local scheduled run uses `GH_DISPATCH_TOKEN` from `.dev.vars` in this folder (gitignored). With a real token, that request **does** dispatch the live workflow on `main`. To check wiring without posting, omit the secret: the handler should fail because `GH_DISPATCH_TOKEN` is missing.

After deploy, Cloudflare records each cron under the Worker's Trigger Events. A non-2xx GitHub response throws, so the event shows as failed.
