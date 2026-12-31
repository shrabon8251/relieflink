import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AreaMap from '../components/AreaMap';
import NeedCard from '../components/NeedCard';
import StatsBar from '../components/StatsBar';
import { fetchAreas, fetchNeeds, fetchAllOffers, computeStats } from '../lib/data';
import { topPriorities, leastCoveredAreas } from '../lib/priority';
import type { Area, Need, Offer, NeedCategory, NeedStatus, Urgency } from '../lib/types';
import { areaLabel } from '../lib/types';
import type { ImpactStats } from '../lib/data';
import { useAuth } from '../lib/auth';

export default function Dashboard() {
  const { profile } = useAuth();
  const location = useLocation();
  // BUG 14: auth guards bounce the user here with a one-line notice in
  // location state (e.g. "Only community members can post a need.").
  // Read it once on mount; dismissing clears it for this visit.
  const [notice, setNotice] = useState<string | null>(
    () => (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<'all' | NeedCategory>('all');
  const [status, setStatus] = useState<'all' | NeedStatus>('all');
  const [urgency, setUrgency] = useState<'all' | Urgency>('all');
  const [areaId, setAreaId] = useState<string>('all');

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, n, o] = await Promise.all([fetchAreas(), fetchNeeds(), fetchAllOffers()]);
      setAreas(a);
      setNeeds(n);
      setOffers(o);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: when Supabase is configured, refresh the board live.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = window.setInterval(() => {
      load();
    }, 30000);
    return () => window.clearInterval(id);
  }, [load]);

  const stats: ImpactStats | null = useMemo(
    () => (areas.length ? computeStats(areas, needs, offers) : null),
    [areas, needs, offers],
  );

  const priorities = useMemo(() => topPriorities(needs, areas, 3), [needs, areas]);

  const coverageGap = useMemo(
    () => leastCoveredAreas(areas, needs, 3),
    [areas, needs],
  );

  const filtered = useMemo(
    () =>
      needs.filter(
        (n) =>
          (category === 'all' || n.category === category) &&
          (status === 'all' || n.status === status) &&
          (urgency === 'all' || n.urgency === urgency) &&
          (areaId === 'all' || n.area_id === areaId),
      ),
    [needs, category, status, urgency, areaId],
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-stone-900">Relief board</h1>
          <p className="mt-1 text-sm text-stone-600">
            {profile ? `Logged in as ${profile.name} (${profile.role})` : ''} · Demo data —
            synthetic, for demonstration only.
          </p>
        </div>
        {profile?.role === 'community' && (
          <Link
            to="/needs/new"
            className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
          >
            + Post a need
          </Link>
        )}
      </div>

      {notice && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="shrink-0 font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="mt-6">
        {stats ? (
          <StatsBar stats={stats} />
        ) : (
          <p className="text-sm text-stone-500">Loading numbers…</p>
        )}
      </div>

      {/* Smart priority + coverage gap */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="text-lg font-bold text-emerald-900">Where help is needed most</h2>
          <p className="text-xs text-emerald-800">
            Ranked by severity, urgency and families affected — no AI, just the numbers.
          </p>
          <ol className="mt-3 space-y-2">
            {priorities.map((p, i) => (
              <li key={p.need.id} className="rounded-lg bg-white p-3 text-sm shadow-sm">
                <span className="font-bold text-stone-900">
                  {i + 1}. {p.need.item}
                </span>
                <span className="block text-stone-600">
                  {p.need.area ? areaLabel(p.need.area) : ''} ·{' '}
                  {p.reason}
                </span>
              </li>
            ))}
            {loading ? (
              <li className="text-sm text-stone-600">Loading needs…</li>
            ) : (
              priorities.length === 0 && (
                <li className="text-sm text-stone-600">No open needs right now.</li>
              )
            )}
          </ol>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="text-lg font-bold text-amber-900">Least covered areas</h2>
          <p className="text-xs text-amber-800">
            Share of needs already matched — the lowest coverage needs help first.
          </p>
          <ul className="mt-3 space-y-2">
            {coverageGap.map((c) => (
              <li key={c.area.id} className="rounded-lg bg-white p-3 text-sm shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-stone-900">
                    {areaLabel(c.area)}
                  </span>
                  <span className="font-bold text-amber-700">{c.pct}% covered</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200">
                  <div className="h-full bg-amber-500" style={{ width: `${c.pct}%` }} />
                </div>
                <span className="mt-1 block text-xs text-stone-500">
                  {c.matched} of {c.total} needs matched
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-6">
        <AreaMap areas={areas} />
      </div>

      {/* Filters */}
      <div className="mt-6 flex flex-wrap gap-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <label className="block min-w-0 max-w-full">
          <span className="text-xs font-semibold text-stone-600">Category</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as 'all' | NeedCategory)}
            className="mt-1 w-full max-w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All categories</option>
            <option value="food">Food</option>
            <option value="water">Water</option>
            <option value="medicine">Medicine</option>
            <option value="shelter">Shelter</option>
            <option value="boat">Boat / Rescue</option>
            <option value="clothes">Clothes</option>
          </select>
        </label>
        <label className="block min-w-0 max-w-full">
          <span className="text-xs font-semibold text-stone-600">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'all' | NeedStatus)}
            className="mt-1 w-full max-w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="committed">Committed</option>
            <option value="in_transit">In transit</option>
            <option value="delivered">Delivered</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label className="block min-w-0 max-w-full">
          <span className="text-xs font-semibold text-stone-600">Urgency</span>
          <select
            value={urgency}
            onChange={(e) => setUrgency(e.target.value as 'all' | Urgency)}
            className="mt-1 w-full max-w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All urgencies</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
          </select>
        </label>
        <label className="block min-w-0 max-w-full">
          <span className="text-xs font-semibold text-stone-600">Area</span>
          <select
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
            className="mt-1 w-full max-w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All areas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {areaLabel(a)}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            setCategory('all');
            setStatus('all');
            setUrgency('all');
            setAreaId('all');
          }}
          className="self-end rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
        >
          Clear filters
        </button>
        <button
          onClick={load}
          className="ml-auto self-end rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
        >
          Refresh
        </button>
      </div>

      {loading && <p className="mt-6 text-sm text-stone-500">Loading needs…</p>}
      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {filtered.map((need) => (
          <NeedCard key={need.id} need={need} allNeeds={needs} onChanged={load} />
        ))}
      </div>
      {!loading && filtered.length === 0 && (
        <p className="mt-6 rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          {/* BUG 15: the old text told every role to "post a new need",
              but only community members can post — donors, NGOs and
              admins would be sent to a page that bounces them away. */}
          {profile?.role === 'community'
            ? 'No needs match these filters. Try clearing a filter, or post a new need.'
            : 'No needs match these filters. Try clearing a filter, or browse all needs.'}
        </p>
      )}
    </div>
  );
}
