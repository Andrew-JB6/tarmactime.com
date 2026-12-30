---
name: instagram-post
description: Make today's Tarmac Time Instagram and LinkedIn job post. Use when Andrew asks to make today's Instagram post, draft a job card, write captions, or prepare the daily @tarmac.time Sourced job. Picks a job, verifies the apply link, renders the approved v2 card, writes captions, and shows Andrew for review. Never publishes; the daily GitHub workflow does that on its own.
---

# Instagram job post

Claude Code owns job-post creation. Clark, a separate Grok Bot agent, owns follows, audience growth, and LinkedIn outreach.

## The automated post

The GitHub workflow `Publish daily job post` already posts one job a day to Instagram `@tarmac.time` and X `@TarmacTime` at 11:00 AM Arizona time, once its secrets are set. See `social/PUBLISHING.md`. Use this skill when Andrew wants a particular job, a reworded caption, a LinkedIn post, or a listing the automation passed over.

- Run `git pull` first: the workflow updates `social/posted.json` on `main`.
- If today already has an entry in `social/posted.json`, tell Andrew before making another Instagram post.
- A hand-made post logged with `--log` and merged to `main` before 11:00 AM replaces that day's automated post. If it is not on `main` by then, the workflow posts too.

This skill itself never posts, schedules, or publishes anything. Do not run `social/publish.mjs publish` or start the workflow with `dry_run` off. Never invent jobs, pay, or requirements.

## Account note

`@tarmac.time` is an Instagram Business account with no Facebook Page linked. The workflow reaches it through Composio, or the Instagram API with Instagram Login.

## When to run

Trigger on requests like:

- make today's Instagram post
- draft the daily job card
- write today's LinkedIn job caption

Instagram is jobs only: one Sourced job post per day, 11:00 AM Arizona time (MST, UTC-7).

## Steps

1. Read `CLAUDE.md`, `social/README.md`, and `social/posted.json`.
2. Pick the job:
   - If Andrew named a job, use that id or slug from `data/jobs.json`.
   - Otherwise run `node social/make-post.mjs --list` and take the next unposted open pilot job, newest first.
   - Skip any id already in `social/posted.json`.
3. Confirm the listing is still on `data/jobs.json` and that `applyUrl` is the employer's own posting. Never use FlightHired, FlyHire, BestPilotJobs, AeroScout, or another aggregator.
4. Re-verify the apply link the day of posting. `node social/make-post.mjs --id <id>` already calls `checkJob()` from `scripts/job-status.mjs`. If the result is `closed`, stop and pick another job. If the result is `unknown`, open the employer URL yourself and confirm the job is still listed.
5. Render and write captions:

```bash
node social/make-post.mjs --id <job-id>
```

This writes `social/out/<date>-<slug>.png`, `social/out/<date>-<slug>-instagram.txt`, and `social/out/<date>-<slug>-linkedin.md`.

6. Open the live employer page. Captions may use only facts from `data/jobs.json` and that page. If the generated caption is thin, rewrite it in Andrew's format without adding unverified details.
7. Show Andrew the card PNG and both captions for review. Wait for his edits.
8. After Andrew says the post is published, log it:

```bash
node social/make-post.mjs --log --id <job-id>
```

Do not log a draft that was only rendered.

## Card

Use the approved v2 design only. The renderer in `social/card.mjs` is the source of truth. Do not restore the old Sourced tag, employer pill, pay pill, icons, or frame.

## Instagram caption

- Short intro, then bullets: role, employer, location, hours/requirements, pay only if disclosed.
- Write out the direct employer apply link. Instagram links are not tappable. Omit `https://`.
- End, in order, with exactly:

```
Save this, and tag a pilot who should see it.

We only repost publicly listed openings. Tarmac Time is not an employer or recruiter — apply through the original listing.
```

- Then hashtags.
- Original captions only.

## LinkedIn caption

Same card. LinkedIn-style caption: full `https://` apply URL, `More verified openings weekly at https://tarmactime.com`, a short question, a repost/follow line, the same disclaimer, then hashtags.

## Photos

`social/photos/<aircraft-family>.jpg`. Families without a photo use `social/photos/fallback.jpg`. Missing families are listed in `social/README.md`.
