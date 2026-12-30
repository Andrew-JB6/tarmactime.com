# Daily auto-publishing

The GitHub workflow **Publish daily job post** posts one Sourced pilot job to Instagram `@tarmac.time` and X `@TarmacTime` every day at 11:00 AM Arizona time (18:00 UTC). GitHub can start scheduled runs some minutes late.

Nothing is posted until you add secrets. Each platform turns on by itself once its secrets are there, **so adding them is what makes it live**: the next 11:00 AM run will post.

## Secrets to add

In GitHub: repository **Settings → Secrets and variables → Actions → New repository secret**.

### Instagram (through Composio)

| Secret | Where the value comes from |
| --- | --- |
| `COMPOSIO_API_KEY` | Composio dashboard, in the project that holds the Instagram connection: the project's API keys, under its settings. It must be a **project API key**, not a personal (user) API key. |
| `COMPOSIO_USER_ID` | Same project: open the ACTIVE Instagram connection under connected accounts and copy its **user ID** (older screens say "entity ID"). It is not the connected account ID that starts with `ca_`. |

A project key only sees connections in its own project. If `tarmac.time` was connected in Composio's "For You" workspace, a key from a different Platform project will not find it. In that case, connect Instagram again inside the project the key belongs to and use that connection's user ID. A dry run shows whether the pair works.

### X

| Secret | Where the value comes from |
| --- | --- |
| `X_API_KEY` | X Developer Console → your app → Keys and tokens → API Key (consumer key) |
| `X_API_SECRET` | Same place → API Key Secret |
| `X_ACCESS_TOKEN` | Same page → Access Token, generated while signed in as `@TarmacTime` |
| `X_ACCESS_SECRET` | Same place → Access Token Secret |

Before you generate the access token, set the app's user authentication to **Read and write**. A token made while the app was read-only stays read-only, so regenerate it if you change this later. The X account also needs API credits.

### Instagram without Composio (optional fallback)

Used only when the two Composio secrets are not both set.

| Secret | Where the value comes from |
| --- | --- |
| `IG_USER_ID` | Meta app dashboard → Instagram → API setup with Instagram login: the account's Instagram user ID |
| `IG_ACCESS_TOKEN` | Same page: a token for `tarmac.time` with `instagram_business_basic` and `instagram_business_content_publish`. Long-lived tokens expire after about 60 days, and this workflow does not renew them. |

### Optional setting

`X_INCLUDE_URL` goes under the **Variables** tab, not Secrets. Leave it unset for posts that end with `Apply via the link in our bio.` ($0.015 each). Set it to `true` to use the employer's apply link instead ($0.20 each). Keep `https://tarmactime.com` in the X bio while it is off.

The workflow also needs Actions to have write access to `main`, which the daily jobs refresh already uses.

## Dry run

**On GitHub:** Actions → Publish daily job post → Run workflow → leave **Dry run** ticked. It posts and commits nothing. The log shows the job and both captions, and the card is attached to the run as `dry-run-post`. If secrets are set, it also signs in to each platform and confirms the account name. X charges about $0.01 for that check.

GitHub shows the Run workflow button only once the workflow file is on `main`.

**On your computer** (needs Chrome, and ffmpeg unless you are on a Mac):

```bash
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node social/publish.mjs prepare --dry-run
```

Files go to `social/out/`, which git ignores.

To post right away, run the workflow from `main` with **Dry run** unticked. It will not post a second job on a day that already has one.

## What a run does

1. Takes the newest job on the board that is not in `social/posted.json` and whose employer page is confirmed open right then. It passes over links it cannot confirm and listings that need rewording. If none qualify, it skips the day.
2. Renders the card to `social/published/YYYY-MM-DD-<slug>.png`, plus a `.jpg` because Instagram accepts only JPEG.
3. Adds the job to `social/posted.json` as `pending` and pushes both to `main`. Instagram fetches the card from that commit's public GitHub address.
4. Posts to each platform separately, then pushes the post IDs and links to `social/posted.json`.

## When something goes wrong

The run fails and GitHub emails you. Each platform's `status` in `social/posted.json` says what happened:

| Status | Meaning | What to do |
| --- | --- | --- |
| `posted` | Live, with its ID and link | Nothing |
| `skipped` | No secrets for that platform | Nothing |
| `failed` | Did not post | Fix the cause and run the workflow again the same day. It posts only where it is missing. |
| `unconfirmed` | The platform's answer was lost, so it may be live | Look at the account. It is never retried automatically. |
| `pending` | The run stopped partway | Same as `unconfirmed` |

If every platform failed, the job is taken back out of `posted.json` so the next run can use it.

To stop posting, disable the workflow in the Actions tab or delete that platform's secrets.

Each day adds about 1 MB of images to the repository. Old files in `social/published/` can be deleted at any time.
