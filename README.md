# ReliefLink — Disaster Relief Coordination

**Live:** https://relieflink-orcin.vercel.app/

When disaster hits, relief exists — but the connection between the people who need help and the organisations that can give it does not. ReliefLink is that connection: communities post exactly what they need, NGOs and donors commit supplies, and every delivery is tracked until the community confirms it arrived.

Built for the SEU CS SPARK 2026 Hackathon Preliminary Round — Domain C, SDG 17, Target 17.17 (partnerships that deliver).

## The problem

In the 2024 floods in Feni, help poured in from all over the country — but one village got help from three NGOs, and the village next to it got nothing. Nobody could see the whole picture: not the families, not the NGOs, not the people coordinating. Relief went where it was already going, not where it was needed most.

## How it works

1. **A community posts a need.** A community member describes what is needed, how much, and how urgent it is — and taps the map, which fills in the district, upazila and village for them. No long form, no spelling.
2. **NGOs and donors commit.** They commit a quantity against the need. They can never commit more than what is still needed — the server checks it on every commit.
3. **Delivery is tracked.** Each offer moves from committed to in transit to delivered.
4. **The community confirms each delivery, one by one.** A need only shows "Verified delivery" when every offer on it has been confirmed.
5. **If a delivery never arrives, the community reports it.** The offer stops counting, the need reopens so someone else can help, and an admin clears the dispute once it is fixed. Nothing is hidden.

## Features

- **Bangladesh map** — a choropleth of affected districts with English labels; clicking the map fills in the post-a-need form. The whole country stays in frame.
- **Needs board** — open, committed, in-transit, delivered and closed needs with live counts, plus an Impact page showing deliveries, partners and coverage.
- **Commit guard** — the still-needed quantity is checked live when committing, and a server-side check blocks any commit that would go over what is left.
- **Per-offer verification** — the community confirms each delivered offer separately; the "Verified delivery" badge appears only when all offers are confirmed.
- **Dispute-reopen** — disputing a delivery stops it counting toward the need, reopens the need for new offers, and lets an admin clear it.
- **FairShare score and planner** — every open need gets an explainable priority score out of 110 (see below). The planner takes the stock an NGO has and builds a fair plan: highest score first, never more than a need still needs, committed in one click.
- **Admin forecast** — an admin can create a forecast need before a disaster arrives, but only with a stated basis (for example a flood outlook). There is no live forecast feed; a forecast is always labelled as a forecast.
- **Admin tools** — dashboard, close/reopen needs, delete needs and offers, and a read-only users list.
- **Contact privacy** — a person's full phone number and email are shown only to the owner, an admin, or someone who has an offer on a need that person posted. Everyone else sees them masked.
- **Volunteers** — people can sign up as volunteers, join a need, and appear in the volunteers directory.
- **Notifications** — a bell with updates about needs and offers that concern you.
- **Share a need** — every need has a shareable link and a short text summary; posting warns you if a very similar need already exists.
- **Forgot password** — request a reset link by email, then set a new password.
- **Login lock** — after 5 failed sign-in attempts, sign-in locks for a growing delay (30s, then 60s, then 90s), with a countdown.

## FairShare score — how a need scores out of 110

Six visible parts, added together. The dashboard shows the full breakdown under "Why this rank?", and the parts always add up exactly to the score.

| Part | Points |
|---|---|
| Severity — critical 40, high 30, moderate 20, low 10 | up to 40 |
| Urgency — urgent 20, high 12, normal 5 | up to 20 |
| Families affected — families ÷ 1,000 | up to 15 |
| Still needed — 15 × (still needed ÷ total quantity) | up to 15 |
| Days unmet — 1 point per day since the need was posted | up to 10 |
| Area coverage — 10 × (1 − area coverage): an area with 0% coverage scores 10, a fully covered area scores 0 | up to 10 |

Example: a critical (40) and urgent (20) need in an area with 10,000 affected families (10), half still needed (7.5), open for 8 days (8), in an area that is 20% covered (8) scores 93.5.

The planner uses the same score. It works greedily — highest score first — and only matches a need with stock in the same unit, so food packets never get "allocated" against a need measured in kilograms.

## Demo accounts

Use the **Fill** button on the login page to sign in with any of these. The passwords are demo passwords for a demo project — do not reuse them anywhere real.

| Account | Email | Password | What it is for |
|---|---|---|---|
| Admin | admin@relieflink.demo | Admin@1234 | Admin dashboard, forecast, close/reopen, delete, users |
| NGO (Feni) | ngo@relieflink.demo | Ngo@1234 | Feni Relief Foundation — commits supplies |
| NGO (Khulna) | ngo2@relieflink.demo | Ngo@1234 | Khulna Relief Foundation — commits supplies |
| Community | community@relieflink.demo | Community@1234 | Rahim Uddin, Feni — posts needs, confirms deliveries |
| Community (clean) | community2@relieflink.demo | Community@1234 | Karim Uddin, Feni — a clean account with no posts yet |
| Donor | donor@relieflink.demo | Donor@1234 | Tanvir Hasan, Dhaka — commits supplies |

## Tech stack

- **Frontend:** React 19 + TypeScript + Vite, Tailwind CSS 4, React Router 7, Leaflet (react-leaflet) for the map. Single-page app; `vercel.json` rewrites all routes to `index.html`.
- **Backend:** Supabase — Postgres database, Supabase Auth, row-level security, and database functions (RPCs) for the state changes that must be atomic: committing, confirming, disputing, clearing a dispute, deleting, and the public stats.
- **Hosting:** Vercel (production). The demo data shown on the live site is synthetic and labelled "Demo data — synthetic".

## Run it locally

```bash
npm install
cp .env.example .env   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev            # http://localhost:5173
npm run build          # tsc + vite build
```

You need a Supabase project. The SQL in `supabase/` is the record of the database: `schema.sql` for the tables, `rpc.sql` for the functions, and the `migrate-v*.sql` files in order (v04–v12) for the changes made after the first schema. Never put the Supabase `service_role` key in the frontend — the `.env.example` only asks for the URL and the public anon key.

## Data model (short version)

- `profiles` — one row per user: name, role (community, ngo, donor, admin), organisation, phone, district.
- `affected_areas` — one row per affected place: district, upazila, village, disaster type, severity, families affected, map position.
- `needs` — posted by a community member: area, category (food, water, medicine, shelter, boat, clothes), item, quantity, unit, urgency, status (open, committed, in transit, delivered, closed), plus `is_predicted` and `predicted_basis` for forecast needs.
- `offers` — a commitment against a need: who offered, how much, status (committed, in transit, delivered), whether the community confirmed it, and a dispute reason if one was reported.
- `volunteers` and `need_volunteers` — who volunteered and which needs they joined.

The database functions that change state: `commit_offer`, `update_offer_status`, `confirm_offer`, `dispute_offer`, `clear_dispute`, `delete_need`, `delete_offer`, `public_stats`. See `docs/architecture.md` for the full picture.

## What ReliefLink does not do

- No offline mode and no SMS — the app needs an internet connection.
- No photo or OTP proof of delivery — confirmation is the community pressing "Received".
- No branded emails — password-reset mail comes from Supabase's default sender.

## AI use — disclosure (Rulebook §6.1.7)

Team Ctrl Freaks designed and built ReliefLink. The idea, the features, the design decisions, the testing, and the final work are the team's own. Generative AI tools (Muse and ChatGPT) were used only as assistants — to help draft code, review ideas, and draft documentation — and everything they produced was reviewed, tested, and changed by the team before use. AI did not design the project, choose the features, or test and submit it.

Third-party libraries and services used: React, Vite, Tailwind CSS, Leaflet, Supabase (Postgres, Auth), Vercel hosting. All demo data on the live site is synthetic and labelled "Demo data — synthetic".

Everything in this README describes what the code actually does — no feature is claimed that is not built and running.
