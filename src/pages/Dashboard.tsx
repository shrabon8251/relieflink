import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import AreaMap from '../components/AreaMap';
import NeedCard from '../components/NeedCard';
import StatsBar from '../components/StatsBar';
import { fetchAreas, fetchNeeds, fetchAllOffers, computeStats } from '../lib/data';
import { areaCoverage, leastCoveredAreas, remainingQty } from '../lib/priority';
import { topNeeds } from '../lib/fairshare';
import type { Area, Need, Offer, NeedCategory, NeedStatus, Urgency } from '../lib/types';
import { areaLabel } from '../lib/types';
import type { ImpactStats } from '../lib/data';
import { useAuth } from '../lib/auth';

// Shareable filters (BUG 49): the URL query params ARE the filter state
// (?category=food&status=open&urgency=urgent&area=<area id>), read fresh
// on every render — never cached in component state. That keeps the URL
// and the filters from drifting apart: a pasted link, a reload, or
// back/forward all apply, and changing a filter updates the URL
// (replace, no reload, no new history entry). Invalid values fall back
// to 'all'.
function parseCategory(v: string | null): 'all' | NeedCategory {
  return v === 'food' || v === 'water' || v === 'medicine' || v === 'shelter' || v === 'boat' || v === 'clothes'
    ? v
    : 'all';
}
function parseStatus(v: string | null): 'all' | NeedStatus {
  return v === 'open' || v === 'committed' || v === 'in_transit' || v === 'delivered' || v === 'closed'
    ? v
    : 'all';
}
function parseUrgency(v: string | null): 'all' | Urgency {
  return v === 'urgent' || v === 'high' || v === 'normal' ? v : 'all';
}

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
  const [searchParams, setSearchParams] = useSearchParams();
  const category = parseCategory(searchParams.get('category'));
  const status = parseStatus(searchParams.get('status'));
  const urgency = parseUrgency(searchParams.get('urgency'));
  const areaParam = searchParams.get('area') ?? 'all';

  // Changing a filter writes the URL (replace); the filters above read
  // it back on the next render, so there is exactly one source of truth.
  const updateFilter = (key: 'category' | 'status' | 'urgency' | 'area', value: string) => {
    const params = new URLSearchParams(searchParams);
    if (value === 'all') params.delete(key);
    else params.set(key, value);
    setSearchParams(params, { replace: true });
  };
  const clearFilters = () => setSearchParams(new URLSearchParams(), { replace: true });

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

  // The area param may hold an id or a district name; resolve it against
  // the loaded areas during render. An id that matches an area wins;
  // otherwise a district name matching exactly one area resolves to it;
  // anything else becomes 'all'.
  const effectiveAreaId = useMemo(() => {
    if (areaParam === 'all' || areas.length === 0) return areaParam;
    if (areas.some((a) => a.id === areaParam)) return areaParam;
    const byDistrict = areas.filter(
      (a) => a.district.toLowerCase() === areaParam.toLowerCase(),
    );
    return byDistrict.length === 1 ? byDistrict[0].id : 'all';
  }, [areas, areaParam]);

  const stats: ImpactStats | null = useMemo(
    () => (areas.length ? computeStats(areas, needs, offers) : null),
    [areas, needs, offers],
  );

  // FairShare: per-area coverage fraction (matched / total needs) feeds
  // the score — a 0%-covered area adds 10 points, a 100%-covered area 0.
  const coverageByAreaId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of areas) {
      const c = areaCoverage(a.id, needs);
      map[a.id] = c.total ? c.matched / c.total : 0;
    }
    return map;
  }, [areas, needs]);

  const priorities = useMemo(
    () => topNeeds(needs, areas, coverageByAreaId, 3),
    [needs, areas, coverageByAreaId],
  );

  const coverageGap = useMemo(
    () => leastCoveredAreas(areas, needs, 3),
    [areas, needs],
  );

  const filtered = useMemo(
    () =>
      needs
        .filter(
          (n) =>
            (category === 'all' || n.category === category) &&
            (status === 'all' || n.status === status) &&
            (urgency === 'all' || n.urgency === urgency) &&
            (effectiveAreaId === 'all' || n.area_id === effectiveAreaId),
        )
        // Deterministic order (BUG 49): fetchNeeds already returns
        // newest-first, but equal created_at values can shuffle between
        // refreshes — tie-break on id so the order is stable.
        .sort(
          (a, b) =>
            b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
        ),
    [needs, category, status, urgency, effectiveAreaId],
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
        {stats && (
          <p className="mt-2 text-xs text-stone-500">
            Open = still needs help · Committed = promised or on its way · Delivered = received.
            The three add up to every need on the board — closed needs are not in these counts.
          </p>
        )}
      </div>

      {/* Smart priority + coverage gap */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="text-lg font-bold text-emerald-900">Where help is needed most</h2>
          <p className="text-xs text-emerald-800">
            Ranked by the FairShare score (out of 110) — severity, urgency, families,
            still-needed, days unmet and area coverage. No AI, just the numbers.
          </p>
          <ol className="mt-3 space-y-2">
            {priorities.map((p, i) => (
              <li key={p.need.id} className="rounded-lg bg-white p-3 text-sm shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-bold text-stone-900">
                    {i + 1}. {p.need.item}
                  </span>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                    Score {p.score.toFixed(1)} / 110
                  </span>
                </div>
                <span className="block text-stone-600">
                  {p.need.area ? areaLabel(p.need.area) : ''} ·{' '}
                  {remainingQty(p.need).toLocaleString()} of {p.need.quantity.toLocaleString()}{' '}
                  {p.need.unit} still needed
                </span>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs font-semibold text-emerald-700 hover:underline">
                    Why this rank?
                  </summary>
                  <ul className="mt-1 space-y-0.5 text-xs text-stone-600">
                    {p.breakdown.map((b) => (
                      <li key={b.label} className="flex justify-between gap-2">
                        <span>{b.label}</span>
                        <span className="font-semibold text-stone-800">
                          {b.points.toFixed(1)} pts
                        </span>
                      </li>
                    ))}
                    <li className="flex justify-between gap-2 border-t border-stone-200 pt-0.5 font-bold text-stone-900">
                      <span>Total</span>
                      <span>{p.score.toFixed(1)} / 110</span>
                    </li>
                  </ul>
                </details>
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
            onChange={(e) => updateFilter('category', e.target.value)}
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
            onChange={(e) => updateFilter('status', e.target.value)}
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
            onChange={(e) => updateFilter('urgency', e.target.value)}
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
            value={effectiveAreaId}
            onChange={(e) => updateFilter('area', e.target.value)}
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
          onClick={clearFilters}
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

      {!loading && (
        <p className="mt-6 text-sm text-stone-600">
          {filtered.length === needs.length
            ? `${needs.length} needs shown`
            : `${filtered.length} of ${needs.length} needs shown`}
        </p>
      )}

      <div className="mt-3 grid gap-4 md:grid-cols-2">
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
