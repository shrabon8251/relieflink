import { DEMO_ACCOUNTS } from '../lib/demoData';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-bold text-stone-900">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-stone-700">{children}</div>
    </section>
  );
}

export default function Docs() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
        ReliefLink · Documentation
      </p>
      <h1 className="mt-2 text-3xl font-bold text-stone-900">Docs</h1>
      <p className="mt-2 text-stone-600">
        Everything about ReliefLink — what it is, how to run it, how to test it, and what it
        cannot do yet.
      </p>

      <div className="mt-8 space-y-6">
        <Section title="1. Overview">
          <p>
            Every year, floods — and cyclones and other natural disasters — hit Bangladesh.
            NGOs, donors and volunteers rush to help, but there is no coordination. One area
            gets relief from three NGOs while another area gets nothing. Donors don&apos;t know
            where to send money, volunteers don&apos;t know where to go, and nobody can see
            whether the relief actually arrived.
          </p>
          <p>
            ReliefLink is one coordination platform: affected communities post what they need,
            NGOs commit supplies, donors and volunteers respond, and every delivery is tracked
            — open → committed → in transit → delivered — until it arrives. An admin watches
            the impact statistics and can close or reopen a need; a delivery only counts as
            verified after the community confirms receipt.
          </p>
          <p>
            <strong>Domain:</strong> C — SDG 17: Partnerships for the Goals. <strong>UN Target:</strong>{' '}
            17.17 — effective public, public-private and civil society partnerships.
          </p>
        </Section>

        <Section title="2. How it works">
          <p>
            <strong>Community</strong> posts a need (area, category, item, quantity, urgency).{' '}
            <strong>NGO / Donor</strong> picks a specific need and commits a quantity. The offer
            moves committed → in transit → delivered, and the community sees every step.{' '}
            <strong>Admin</strong> watches impact statistics (needs fulfilled, families
            reached, active NGOs, deliveries verified by communities, unmet demand) and can
            close or reopen a need.
          </p>
          <p>
            The platform is disaster-agnostic: areas carry a <code>disaster_type</code> field
            (flood, cyclone, earthquake, landslide, drought, cold wave). Floods are the launch
            scenario; cyclone data is seeded as well — and so is the current December 2026
            winter cold wave in Naogaon (blankets and warm clothes), so the demo follows the
            real situation right now.
          </p>
          <p>
            <strong>Smart Relief Priority Engine:</strong> the dashboard ranks open needs by
            severity × urgency × families affected, so NGOs see where help is needed most —
            rule-based, no AI API. <strong>Duplicate Relief Prevention:</strong> committing more
            than a need still requires shows a warning and suggests the most underserved open
            need in the same category. <strong>Verified Delivery:</strong> a delivery only counts
            as verified after the community confirms receipt. <strong>Coverage Gap:</strong> every
            area shows the % of its needs already matched.
          </p>
        </Section>

        <Section title="3. Setup">
          <p>Run it locally:</p>
          <pre className="overflow-x-auto rounded-lg bg-stone-900 p-4 text-xs text-stone-100">
{`git clone https://github.com/shrabon8251/relieflink.git
cd relieflink
npm install
cp .env.example .env
# fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev`}
          </pre>
          <p>Supabase setup: create a free project, run <code>supabase/schema.sql</code> (tables
          + RLS policies) in the SQL Editor, then run <code>supabase/rpc.sql</code> (the
          commit / delivery / stats functions — offers are made only through these), create the
          4 demo users below (Authentication → Add user, email confirm OFF), then run{' '}
          <code>supabase/seed.sql</code>. Enable Realtime on <code>needs</code> and{' '}
          <code>offers</code> (Database → Replication).</p>
          <p>
            Already-live project? If the database already ran an older version of these
            files, run the delta migrations in order instead of re-running the full files:{' '}
            <code>supabase/migrate-fixes.sql</code>, then{' '}
            <code>supabase/migrate-landing-fix.sql</code>, then{' '}
            <code>supabase/migrate-r6.sql</code>, then{' '}
            <code>supabase/migrate-register-trigger.sql</code>. Each runs once and deletes no
            data.
          </p>
          <p>
            Registration: the live project has email confirmation ON. A new account gets a
            confirmation email and must confirm before logging in; the{' '}
            <code>on_auth_user_created</code> trigger in <code>schema.sql</code> creates the
            profile row automatically, so signup never fails on the profile insert. The 4
            demo accounts below are pre-confirmed, so they log in straight away.
          </p>
          <p>
            Deploy: import the repo in Netlify, set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> as environment variables, deploy. Requirements:
            Node.js 20+, npm, a free Supabase account, a free Netlify account. No paid service
            is used anywhere.
          </p>
        </Section>

        <Section title="4. Demo credentials">
          <p>Demo-only accounts, public by design. Each role sees a different view.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2">Password</th>
                </tr>
              </thead>
              <tbody>
                {DEMO_ACCOUNTS.map((a) => (
                  <tr key={a.email} className="border-b border-stone-100 last:border-0">
                    <td className="py-2 pr-3 font-semibold capitalize text-stone-900">{a.profile.role}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-stone-700">{a.email}</td>
                    <td className="py-2 font-mono text-xs text-stone-700">{a.password}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="5. Test materials">
          <p>
            <strong>Seed data (synthetic — demo data, labelled in the app):</strong> 7 affected
            areas — Feni Sadar (flood, critical, 12,000 families), Noakhali Begumganj (flood,
            high, 8,000), Cumilla Burichang (flood, high, 6,500), Sylhet Companiganj (flood,
            moderate, 4,000), Kurigram Sadar (flood, moderate, 5,500), Khulna Koyra (cyclone,
            high, 7,000), Naogaon Sadar (cold wave, high, 6,500) — and 13 needs across food,
            water, medicine, shelter, boat and clothes, covering every status (8 open, 3
            committed, 1 in transit, 1 delivered). The Naogaon cold-wave needs are Blankets
            2,000 (committed) and Warm clothes for children 500 (open).
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li><strong>T1 — Login, all roles:</strong> log in with each of the 4 demo accounts. Each logs in; the dashboard shows the correct role&apos;s view.</li>
            <li><strong>T2 — Map:</strong> open the dashboard. 7 areas on the Bangladesh map, coloured by severity; click Feni Sadar → critical, 12,000 families; Naogaon shows the cold wave.</li>
            <li><strong>T3 — Filters:</strong> filter the needs board by category = food, then status = open. Only matching needs are listed.</li>
            <li><strong>T4 — Post a need:</strong> as Community, post a need (Feni Sadar, food, 100 packets, urgent). It appears on the board as open.</li>
            <li><strong>T5 — Commit an offer:</strong> as NGO, open the new need, commit 100. The need becomes committed.</li>
            <li><strong>T6 — Delivery tracking:</strong> as NGO, move the offer committed → in transit → delivered. The need shows delivered.</li>
            <li><strong>T7 — Admin:</strong> as Admin, open the dashboard. The new need and offer are listed; impact stats have increased.</li>
            <li><strong>T8 — Docs:</strong> open /docs without logging in. This page loads.</li>
            <li><strong>T9 — Priority engine:</strong> open the dashboard. “Where help is needed most” lists 3 open needs, ranked — Feni food/water first (critical area, urgent, 12,000 families).</li>
            <li><strong>T10 — Duplicate prevention:</strong> as NGO, open the Feni dry-food need (500 packets) and try to commit 600. A warning appears: only the remaining quantity is still needed, with a suggestion to help another area instead.</li>
            <li><strong>T11 — Verified delivery:</strong> as NGO, mark an offer delivered; then log in as Community (the poster) and confirm receipt. The need shows “✓ Verified delivery” only after the community confirms.</li>
            <li><strong>T12 — Coverage gap:</strong> open the dashboard and an area page. Least-covered areas are listed with % bars; the area page shows its coverage %.</li>
            <li><strong>T13 — Bangladesh map:</strong> open the landing page. All 64 districts are drawn; Feni is red (critical), Noakhali/Cumilla/Khulna/Naogaon orange, Sylhet/Kurigram yellow, the rest grey. Click Feni → a popup shows “Feni — Sadar, Flood · critical, 12,000 families affected” with a “View needs” link.</li>
            <li><strong>T14 — Over-commit blocked by the database:</strong> as NGO, open the Feni dry-food need (500 packets) and try to commit 600. The commit is rejected with “Only … still needed” — enforced by the <code>commit_offer()</code> database function, not just the frontend warning.</li>
            <li><strong>T15 — Location anywhere:</strong> post a need → "My area is not listed" → Rangpur, Pirgachha, village Kandi, pin on the map. The new area appears on the dashboard and the Bangladesh map (Rangpur coloured); the need shows "Rangpur — Pirgachha, Kandi".</li>
          </ol>
        </Section>

        <Section title="6. Third-party disclosures">
          <ul className="list-disc space-y-1 pl-5">
            <li><strong>Supabase</strong> — PostgreSQL database, authentication, realtime updates.</li>
            <li><strong>Leaflet + OpenStreetMap</strong> — interactive map and map tiles (free, no API key).</li>
            <li><strong>Netlify</strong> — hosting the live frontend application.</li>
            <li><strong>React, Vite, TypeScript, Tailwind CSS</strong> — open-source libraries and frameworks.</li>
          </ul>
          <p>No other third-party API, dataset or paid service is used. All demo data is synthetic and created by the team for this hackathon.</p>
        </Section>

        <Section title="7. AI disclosure">
          <p>
            AI assistants (Muse and ChatGPT) were used for brainstorming the project idea,
            planning the build, drafting documentation, and assisting with implementation
            (application code, database schema, seed data). The team reviewed, understood,
            tested and deployed the code, and owns the submission. No AI-generated code was
            submitted without the team reviewing and understanding it.
          </p>
        </Section>

        <Section title="8. Adoption & sustainability">
          <p>
            Free core, forever, for communities and NGOs — posting needs, committing offers,
            tracking deliveries and the admin dashboard cost nothing. Adoption path: pilot with
            one district relief office and 2–3 NGOs in the next flood season. Future revenue
            (never touching the free core): institutional reporting dashboards for District
            Administration and large NGOs, and coordination services for corporate CSR relief
            drives.
          </p>
        </Section>

        <Section title="9. Limitations">
          <ul className="list-disc space-y-1 pl-5">
            <li>Needs can be posted for any location in Bangladesh — pick a listed area, or add a new one with district (all 64), upazila, village and an exact map pin (tap the map or use GPS). New areas appear on the dashboard and the Bangladesh map right away.</li>
            <li>All demo data is synthetic — seeded example areas, needs and offers, clearly labelled. It is not live government or NGO disaster data.</li>
            <li>No payment gateway — donations are pledges recorded on the platform, not processed payments.</li>
            <li>No SMS or push alerts — status updates are visible in the app only.</li>
            <li>English only in the MVP.</li>
            <li>Registration needs email confirmation on the live project — a new account must confirm by email before logging in (the 4 demo accounts are pre-confirmed).</li>
            <li>The maps need internet — Leaflet tiles come from OpenStreetMap, so the map is blank offline (the rest of the app still works).</li>
            <li>Looking up one need loads the full needs list first (no per-need query yet).</li>
            <li>The admin “unmet demand” total adds quantities across different units (food packets, blankets, boats) — read it as total items, not one unit.</li>
            <li>Floods are the launch scenario; the platform supports other disaster types through a disaster_type field. Seeded data covers flood (5 areas), cyclone (Khulna Koyra) and the current December 2026 winter cold wave (Naogaon — blankets and warm clothes; based on current news reports, all numbers synthetic).</li>
            <li>Built in 24 hours for the hackathon preliminary round; production hardening (rate limiting, audit logs, moderation tooling) is future work.</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}
