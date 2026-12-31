import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AreaMap from '../components/AreaMap';
import StatsBar from '../components/StatsBar';
import { fetchAreas, fetchNeeds, fetchImpactStats } from '../lib/data';
import { topPriorities } from '../lib/priority';
import type { Area, Need } from '../lib/types';
import { CATEGORY_LABELS } from '../lib/types';
import type { ImpactStats } from '../lib/data';

export default function Landing() {
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [stats, setStats] = useState<ImpactStats | null>(null);
  // The stats section has its own loading flag: it used to share one
  // flag with the areas + needs fetches, so a single slow or hung fetch
  // froze the numbers on "Loading live numbers…" even after the stats
  // themselves had arrived (the 30s refresh sets them directly). Each
  // fetch now settles on its own — the numbers show as soon as they
  // arrive, whatever the map and the need list are doing.
  const [statsLoading, setStatsLoading] = useState(true);

  // Stats, areas and needs load independently: if one fetch fails the
  // others still render (a failed map fetch must not hide the numbers).
  useEffect(() => {
    let mounted = true;
    fetchImpactStats()
      .then((s) => {
        if (mounted) setStats(s);
      })
      .catch(() => {
        // A failed stats fetch shows "Live numbers unavailable".
      })
      .finally(() => {
        if (mounted) setStatsLoading(false);
      });
    fetchAreas()
      .then((a) => {
        if (mounted) setAreas(a);
      })
      .catch(() => {
        // Areas failed to load — the map renders empty, the rest stands.
      });
    fetchNeeds()
      .then((n) => {
        if (mounted) setNeeds(n);
      })
      .catch(() => {
        // Needs failed to load — the urgent list renders empty.
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Refresh the stats every 30s, same as the Dashboard, so Home and
  // Dashboard never show different snapshots of a changing database.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = window.setInterval(() => {
      fetchImpactStats()
        .then((s) => setStats(s))
        .catch(() => {
          // A failed refresh keeps the last good numbers.
        });
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div>
      {/* Hero */}
      <section className="border-b border-stone-200 bg-emerald-900 text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:py-20">
          <p className="text-sm font-semibold uppercase tracking-widest text-emerald-300">
            SDG 17 · Partnerships for the Goals
          </p>
          <h1 className="mt-3 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">
            The right relief, to the right people, at the right time.
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-emerald-100">
            Every year floods hit Bangladesh in the monsoon — and cold waves grip the
            north in winter. Relief arrives — but not where it is needed most.
            ReliefLink connects affected communities, NGOs, donors and volunteers on one map,
            so no village is forgotten.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/dashboard"
              className="rounded-lg bg-white px-5 py-3 text-sm font-bold text-emerald-900 hover:bg-emerald-50"
            >
              Open the live board
            </Link>
            <Link
              to="/register"
              className="rounded-lg border border-emerald-300 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800"
            >
              Join as NGO / Volunteer
            </Link>
          </div>
          <p className="mt-4 text-xs text-emerald-200">
            Demo data — synthetic, for demonstration only.
          </p>
        </div>
      </section>

      {/* Stats */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        {statsLoading ? (
          <p className="text-sm text-stone-500">Loading live numbers…</p>
        ) : stats ? (
          <StatsBar stats={stats} />
        ) : (
          <p className="text-sm text-stone-500">Live numbers unavailable right now.</p>
        )}
      </section>

      {/* Problem / solution */}
      <section className="mx-auto max-w-6xl px-4 py-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-red-200 bg-red-50 p-6">
            <h2 className="text-xl font-bold text-red-900">The problem</h2>
            <p className="mt-2 text-stone-700">
              One area gets relief from three NGOs while another area gets nothing. Donors
              don&apos;t know where to send money, volunteers don&apos;t know where to go, and
              nobody can see whether the relief actually arrived.
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6">
            <h2 className="text-xl font-bold text-emerald-900">The solution</h2>
            <p className="mt-2 text-stone-700">
              Communities post what they need. NGOs commit supplies to a specific need.
              Every delivery is tracked — open → committed → in transit → delivered — until
              it arrives. An admin verifies it all.
            </p>
          </div>
        </div>
      </section>

      {/* Map */}
      <section className="mx-auto max-w-6xl px-4 py-6">
        <h2 className="text-2xl font-bold text-stone-900">Bangladesh — where help is needed</h2>
        <p className="mt-1 text-sm text-stone-600">
          Every district, coloured by how bad the situation is. Red districts are in critical
          condition. Tap a district to see its needs.
        </p>
        <div className="mt-4">
          <AreaMap areas={areas} />
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-6">
        <h2 className="text-2xl font-bold text-stone-900">How it works</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {[
            { step: '1', title: 'Community posts a need', text: 'A flood-affected family or local volunteer posts what is needed — food, water, medicine, shelter, boats — with quantity and urgency.' },
            { step: '2', title: 'NGO commits supplies', text: 'An NGO or donor picks a specific need and commits a quantity. The need moves from open to committed — visible to everyone.' },
            { step: '3', title: 'Delivery is tracked', text: 'The offer moves in transit, then delivered. The community confirms arrival. Admin verifies, and the impact counter grows.' },
          ].map((s) => (
            <div key={s.step} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-700 text-base font-bold text-white">
                {s.step}
              </span>
              <h3 className="mt-3 font-bold text-stone-900">{s.title}</h3>
              <p className="mt-1 text-sm text-stone-600">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Open needs preview */}
      <section className="mx-auto max-w-6xl px-4 py-6">
        <div className="flex items-baseline justify-between">
          <h2 className="text-2xl font-bold text-stone-900">Most urgent needs</h2>
          <Link to="/dashboard" className="text-sm font-semibold text-emerald-700">
            See all →
          </Link>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {topPriorities(needs, areas, 3).map(({ need: n }) => (
              // BUG 18: these cards looked clickable (hover shadow) but did
              // nothing — each one now links to its area's detail page.
              // There is no need-detail route by design, so the area page
              // is the right destination. The category line also used to
              // render the raw value ("BOAT") instead of the label map
              // the Dashboard uses ("Boat / Rescue").
              <Link
                key={n.id}
                to={n.area ? `/areas/${n.area.id}` : '/dashboard'}
                className="block rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  {CATEGORY_LABELS[n.category]}
                </p>
                <p className="mt-0.5 font-bold text-stone-900">{n.item}</p>
                <p className="text-sm text-stone-600">
                  {n.area ? `${n.area.district} — ${n.area.upazila}` : ''} · {n.quantity.toLocaleString()} {n.unit}
                </p>
              </Link>
            ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-stone-500">
          <p>
            <span className="font-bold text-stone-800">ReliefLink</span> — SEU CS SPARK 2026
            Hackathon Preliminary Round · Domain C, SDG 17, Target 17.17
          </p>
          <p className="mt-1">
            Demo data is synthetic and for demonstration only. Map data © OpenStreetMap contributors.
          </p>
        </div>
      </footer>
    </div>
  );
}
