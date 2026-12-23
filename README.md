# Strake

Commercial operations for sports clubs: partners, assets, activations, partner hubs and an AI inbox.
Built with Next.js (App Router, Cache Components), Supabase (Postgres + Storage) and Vercel.

## What's in the MVP

| Area | Where | What it does |
| --- | --- | --- |
| Overview | `/overview` | Today strip (emails, ticket requests, overdue steps, queried proof) and delivery stats |
| Inbox | `/inbox` | Emails summarised, suggested actions you accept in one click, and a draft reply. Uses Claude if `ANTHROPIC_API_KEY` is set, otherwise built-in rules |
| Partners | `/partners`, `/partners/[id]` | Live asset library with version history and archive, allocations and requests, obligations, activations, proof |
| Activations | `/activations`, `/activations/[id]` | Plans built from playbooks, with step dates counted back from D-day, owners, and partner steps |
| Asset library | `/assets` | Every partner asset: live, archived (restorable) and needs-fixing |
| Partner hub | `/hub/[token]` | What partners see, with no login: to-dos, artwork uploads, their assets, tickets and hospitality, proof sign-off |
| Proof | `/proof` | Partner sign-off status, with queries first |

There's no login yet: everyone sees the demo club (`DEMO_ORG_SLUG`, default `riverside-fc`).

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in Supabase URL, anon key, service role key (and optionally ANTHROPIC_API_KEY)
npm run dev
```

Database: run the files in `supabase/migrations/` in order (Supabase → SQL Editor), then `supabase/seed.sql` to
(re)build the fictional demo club. **The seed deletes and rebuilds the `riverside-fc` workspace.**

## Storage

All file access goes through `src/lib/storage.ts` (Supabase Storage today). To move to Cloudflare R2 or S3 later,
change that module only. Files live under `<organisation_id>/<partner_id>/...` in a private bucket and are opened with
short-lived signed URLs.
