# ReliefLink — Architecture

A short technical reference for the ReliefLink codebase. It describes what the code actually does. If something here and the code disagree, the code is right.

## Overview

ReliefLink is a single-page React app with no custom server. The browser talks directly to Supabase: Postgres for data, Supabase Auth for sign-in, row-level security (RLS) for who can read and write what, and Postgres functions (called as RPCs) for every state change that must happen atomically — committing, confirming, disputing, deleting.

Live site: https://relieflink-orcin.vercel.app/

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7 |
| Map | Leaflet via react-leaflet, GeoJSON of Bangladesh districts (`src/data/bd-districts.json`) |
| Backend | Supabase (Postgres, Auth, RLS, RPC functions) |
| Hosting | Vercel; `vercel.json` rewrites every route to `index.html` (SPA fallback) |
| Lint | oxlint (`npm run lint`) |
| Build | `npm run build` — `tsc -b && vite build` |

There is a second Vite config, `vite.singlefile.config.ts`, used to build a standalone single-file preview (for screen recordings). It is not the production build.

## Repo layout

```
src/
  main.tsx            entry point
  App.tsx             routes + auth guards
  index.css           Tailwind + global styles
  pages/              one file per route (Landing, Dashboard, PostNeed, Admin,
                      FairSharePlanner, Impact, Volunteers, Profile, ...)
  components/         Navbar, NeedCard, AreaMap, NotificationBell, StatsBar,
                      ShareButton, Avatar, DemoCredentials
  lib/
    supabase.ts       Supabase client (URL + anon key from .env)
    auth.tsx          session + profile, sign-up / sign-in / sign-out
    data.ts           all data access: reads, RPC calls, masking helpers
    types.ts          Profile, Area, Need, Offer + label maps
    fairshare.ts      FairShare Priority Score (/110) + "Why this rank?"
    allocation.ts     FairShare planner engine (greedy allocation)
    priority.ts       remaining quantity, area coverage helpers
    notifications.ts  bell notifications (derived from needs + offers)
    volunteers.ts     volunteer sign-up, joins
    duplicateCheck.ts "similar need already exists" warning on post-a-need
    shareBrief.ts     shareable need link + short text
    demoData.ts       demo profiles, demo accounts, demo seed data
    districts.ts      district list + name aliases
    matching.ts       matching helpers
    reliability.ts    delivery reliability helpers
  data/bd-districts.json   Bangladesh district polygons
supabase/
  schema.sql          tables (profiles, affected_areas, needs, offers)
  rpc.sql             the RPC functions (also the older record of them)
  seed.sql            demo seed data
  migrate-v04.sql ... migrate-v12.sql   schema/function changes, in order
  migrate-v24.sql     NOT run — do not run it; it would regress the Impact
                      headline definition. The live RPCs are the record.
```

## Pages and routes

| Route | Page | Who can open it |
|---|---|---|
| `/` | Landing — map, stats, urgent needs | Anyone |
| `/impact` | Impact — deliveries, partners, coverage | Anyone |
| `/partners/:org` | Partner profile | Anyone |
| `/login`, `/register` | Sign in / sign up (guest-only; signed-in users are sent to the dashboard) | Logged-out users |
| `/reset-password` | Request a reset link, then set a new password | Logged-out users |
| `/dashboard` | Needs board | Signed in |
| `/areas/:id` | One affected area and its needs | Signed in |
| `/needs/new` | Post a need | Community role only |
| `/profile`, `/profile/:id` | Own profile / another user's profile | Signed in |
| `/admin` | Admin dashboard, forecast, close/reopen, delete, users | Admin role only |
| `/volunteers` | Volunteers directory | Signed in |
| `/volunteers/signup` | Become a volunteer | Signed in |
| `/fairshare` | FairShare Allocation Planner | Signed in |
| anything else | "Page not found" | Anyone |

Guards live in `App.tsx` (`RequireAuth`, `RequireAdmin`, `RequireCommunity`, `RequireGuest`). A wrong-role visit redirects to the dashboard with a short notice instead of failing silently, and a deep link remembers where the user was headed so login can send them back.

## Data model

Tables in `supabase/schema.sql` (plus `volunteers` / `need_volunteers` from `migrate-v09`):

- **`profiles`** — one row per user. `id` (matches the Auth user), `email`, `name`, `role` (`community`, `ngo`, `donor`, `admin`), `org_name`, `phone`, `district`, `about`, `avatar_url`. A trigger creates the row when a user signs up.
- **`affected_areas`** — one row per affected place. `district`, `upazila`, `village`, `disaster_type` (flood, cyclone, earthquake, landslide, drought, cold wave), `severity` (critical, high, moderate), `families_affected`, `water_level`, `lat`, `lng`.
- **`needs`** — posted by a community member. `area_id`, `posted_by`, `category` (food, water, medicine, shelter, boat, clothes), `item`, `quantity`, `unit`, `urgency` (urgent, high, normal), `status` (open, committed, in transit, delivered, closed), `verified`, `created_at`. Forecast needs add `is_predicted` (true) and `predicted_basis` (required — the stated basis, e.g. a flood outlook).
- **`offers`** — a commitment against a need. `need_id`, `offered_by`, `org_name`, `quantity`, `note`, `status` (committed, in transit, delivered), `confirmed` (the community confirmed this delivery), `dispute_reason`, `created_at`.
- **`volunteers`** — a volunteer profile (name, phone, district, skills/availability). **`need_volunteers`** — which needs a volunteer joined.

Need status is derived from its offers: a need is open while something is still needed, committed once offers cover part of it, in transit while offers are moving, delivered when all offers are delivered, and closed only when an admin closes it. The rule lives in `recomputeNeedStatus` (`src/lib/data.ts`) and is applied by the RPCs, so the status can never drift from the offers.

## The RPC functions

All state changes that must be atomic go through Postgres functions (called from `src/lib/data.ts`). They run as `SECURITY DEFINER` and check the caller's role inside the database.

| Function | What it does |
|---|---|
| `commit_offer` | Creates an offer. Rejects the commit if the quantity is over what the need still needs — this is the server-side over-commit guard. Recomputes the need status. |
| `update_offer_status` | Moves an offer committed → in transit → delivered. Recomputes the need status. |
| `confirm_offer` | The community confirms one delivered offer (`confirmed = true`). When every offer on the need is confirmed, the need is marked verified. |
| `dispute_offer` | Records a dispute reason. A disputed offer stops counting as delivered or committed, so the need reopens and can receive new offers. |
| `clear_dispute` | Admin only. Clears the dispute and recomputes the need status from the remaining offers. |
| `delete_need` | Admin only. Deletes the need's offers first, then the need. |
| `delete_offer` | Admin only. Deletes one offer and recomputes the need status from the remaining offers. A closed need keeps its terminal status. |
| `public_stats` | The landing headline numbers (areas, families, open / committed / delivered needs). |

Reads are plain Supabase queries with RLS. The landing and Impact pages read through `public_stats` / `computeStats`, which count a need as delivered when its status is delivered, or when it is closed and verified.

## Roles and access

- **community** — posts needs (`/needs/new`), confirms or disputes deliveries on their own needs.
- **ngo** and **donor** — commit supplies against needs. Only these two roles see the commit form.
- **admin** — admin dashboard: forecast needs, close/reopen needs, delete needs and offers, users list.

Enforcement is in two places: route guards in the app (what you can open) and RLS + in-function role checks in the database (what you can actually do). The database is the real boundary — the app guards are only for a clean experience.

## FairShare scoring and planner

**Score** (`src/lib/fairshare.ts`, `scoreNeed`, max 110). Six parts, each rounded to one decimal first, then added — so the breakdown shown under "Why this rank?" always adds up exactly to the score:

- severity: critical 40, high 30, moderate 20, low 10
- urgency: urgent 20, high 12, normal 5
- families: `min(15, families_affected / 1000)`
- still needed: `15 × (remaining quantity / total quantity)`
- days unmet: `min(10, full days since the need was posted)`
- area coverage: `10 × (1 − area coverage fraction)` — an area with 0% coverage scores 10, a fully covered area scores 0

Only open needs with something still needed can rank. Ties break by longest-waiting first, then by id, so the order is deterministic.

**Planner** (`src/lib/allocation.ts`, `/fairshare`). An NGO states its stock (category, quantity, unit, travelling-from district). The engine walks the needs highest-score first and allocates up to what each need still needs — never more. It only matches a need whose unit matches the stock's unit, so packets are never allocated against kilograms. The result shows each allocation, area coverage before and after the plan, families reached, and the least-covered area. "Commit plan" commits every row in one click through the normal `commit_offer` path, so the same server-side guard applies.

Note: the planner carries its own inline copy of the scorer (written before `fairshare.ts` existed). The two use the same weights, but they are separate code — if the formula ever changes, change both.

## Refresh model — polling, not realtime

There is no realtime subscription. The Dashboard and the Impact page re-fetch their data on a 30-second timer (`setInterval(..., 30000)`), and every page loads fresh data when you open it or sign in. That means:

- A commit made in one browser appears in another within about 30 seconds, or immediately on refresh.
- A stale screen can never cause an over-commit: `commit_offer` checks the live still-needed quantity in the database, and the commit form re-fetches the profile fresh at submit.

## Privacy

A profile's full phone number and email are shown only to the owner, an admin, or a user who has an offer on a need that person posted (`hasCommittedToOwner`). Everyone else sees them masked (`maskPhone`, `maskEmail` in `src/lib/data.ts`). The masking is done in the app's display layer. Volunteers choose to be listed in the volunteers directory, so their phones show there.

## Deployment

- **Vercel** hosts the production build from `main`. The live URL is https://relieflink-orcin.vercel.app/ (the older preview URL is stale — do not use it).
- **Supabase** hosts the database and Auth (project `relieflink`, Singapore region, free tier).
- Environment variables (see `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Only the public anon key belongs in the frontend — the `service_role` key must never reach it.
- The demo data on the live site is synthetic and labelled "Demo data — synthetic".

## Run it locally

```bash
npm install
cp .env.example .env   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev            # http://localhost:5173
npm run build          # tsc + vite build
npm run lint           # oxlint
```

For the database, create a Supabase project and run, in order: `supabase/schema.sql`, `supabase/rpc.sql`, then `migrate-v04.sql` through `migrate-v12.sql`. `seed.sql` loads the demo data. Do **not** run `migrate-v24.sql` — it is an old file that would regress the Impact headline definition.

Demo accounts (passwords are demo-only): `admin@` / `Admin@1234`, `ngo@` / `Ngo@1234`, `ngo2@` / `Ngo@1234`, `community@` / `Community@1234`, `community2@` / `Community@1234`, `donor@` / `Donor@1234` — all at `@relieflink.demo`. The login page has a Fill button for each.

## Known limits (honest ones)

- **30-second polling, not realtime.** A second browser sees a change up to 30 seconds later. Refresh shows it at once.
- **Login lock is per browser tab.** After 5 failed attempts sign-in locks for 30s, then 60s, then 90s — but the counter lives in the page, not the server, so opening a new tab resets it. It stops casual guessing, not a determined attack.
- **Contact masking is display-layer only.** The "read profiles" RLS policy still returns full profile rows to any signed-in user through the API; the app masks them before showing. True field-level hiding would need a tighter policy or a view.
- **Admin "unmet demand" mixes units.** The admin dashboard total adds quantities across different units (packets, kg, litres) into one number — read it as total items, not one unit.
- **Forecast is admin-stated, not a live feed.** A forecast need exists because an admin wrote down a basis for it. Nothing in the app fetches a real forecast.

## AI use — disclosure (Rulebook §6.1.7)

Team Ctrl Freaks designed and built ReliefLink. The idea, the features, the design decisions, the testing, and the final work are the team's own. Generative AI tools (Muse and ChatGPT) were used only as assistants — to help draft code, review ideas, and draft documentation — and everything they produced was reviewed, tested, and changed by the team before use. AI did not design the project, choose the features, or test and submit it.

Third-party libraries and services used: React, Vite, Tailwind CSS, Leaflet, Supabase (Postgres, Auth), Vercel hosting. All demo data on the live site is synthetic and labelled "Demo data — synthetic".

This document describes what the code actually does — no feature is claimed that is not built and running.
