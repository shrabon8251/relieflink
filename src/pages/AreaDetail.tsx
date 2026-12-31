import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import NeedCard from '../components/NeedCard';
import { fetchAreas, fetchNeeds } from '../lib/data';
import { areaCoverage } from '../lib/priority';
import { MATCHING_RULES, rankPartners } from '../lib/matching';
import type { Area, Need } from '../lib/types';
import { areaLabel, DISASTER_LABELS, SEVERITY_LABELS } from '../lib/types';
import { useAuth } from '../lib/auth';

export default function AreaDetail() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const [area, setArea] = useState<Area | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [allNeeds, setAllNeeds] = useState<Need[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    // BUG 20: reset the view at the start of every load, so changing the
    // area id in the URL never leaves the previous area on screen with no
    // loading indicator while the new fetch is in flight.
    setLoading(true);
    setArea(null);
    setAreas([]);
    setNeeds([]);
    setAllNeeds([]);
    setError(null);
    try {
      const [areas, allNeeds] = await Promise.all([fetchAreas(), fetchNeeds()]);
      setAreas(areas);
      setAllNeeds(allNeeds);
      setArea(areas.find((a) => a.id === id) ?? null);
      setNeeds(allNeeds.filter((n) => n.area_id === id));
    } catch (err) {
      // A failed fetch must not leave the page stuck on "Loading area…"
      // — and it must not be misread as "Area not found" either.
      setError(err instanceof Error ? err.message : 'Could not load this area.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Smart Match: recommended partners for this area, ranked from past
  // deliveries only (see src/lib/matching.ts for the rules). Above the
  // early returns — hooks must run unconditionally.
  const matches = useMemo(
    () => (area ? rankPartners(area, allNeeds, areas) : []),
    [area, allNeeds, areas],
  );

  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading area…</p>;
  }
  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-red-600">{error}</p>
        <button
          onClick={load}
          className="mt-2 rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
        >
          Try again
        </button>
        <Link to="/dashboard" className="ml-3 mt-2 inline-block font-semibold text-emerald-700">
          ← Back to dashboard
        </Link>
      </div>
    );
  }
  if (!area) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-stone-600">Area not found.</p>
        <Link to="/dashboard" className="mt-2 inline-block font-semibold text-emerald-700">
          ← Back to dashboard
        </Link>
      </div>
    );
  }

  const openCount = needs.filter((n) => n.status === 'open').length;
  const coverage = areaCoverage(area.id, needs);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link to="/dashboard" className="text-sm font-semibold text-emerald-700">
        ← Back to dashboard
      </Link>
      <div className="mt-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
          {DISASTER_LABELS[area.disaster_type]} · {SEVERITY_LABELS[area.severity]}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-stone-900">
          {areaLabel(area)}
        </h1>
        <p className="mt-2 text-stone-600">
          {area.families_affected.toLocaleString()} families affected
          {area.water_level ? ` · Water level: ${area.water_level}` : ''}
        </p>
        <p className="mt-1 text-sm text-stone-500">
          {needs.length} needs posted · {openCount} still open ·{' '}
          <span className="font-semibold text-amber-700">
            {coverage.pct}% covered ({coverage.matched} of {coverage.total} needs matched)
          </span>
        </p>
      </div>

      <div className="mt-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-stone-900">Recommended partners for this area</h2>
        <p className="mt-1 text-sm text-stone-500">{MATCHING_RULES}</p>
        {matches.length === 0 ? (
          <p className="mt-4 rounded-lg bg-stone-50 p-4 text-sm text-stone-600">
            No deliveries recorded in this district yet — any NGO can commit.
          </p>
        ) : (
          <ol className="mt-4 space-y-3">
            {matches.map((m, i) => (
              <li
                key={m.orgName}
                className="flex gap-3 rounded-lg border border-stone-200 p-4"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-bold text-white">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-stone-900">
                    {m.orgName}{' '}
                    <span className="ml-1 text-xs font-semibold text-stone-500">
                      Score {m.score}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-stone-600">{m.reasons.join(' · ')}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-xl font-bold text-stone-900">Needs in this area</h2>
        {profile?.role === 'community' && (
          <Link
            to="/needs/new"
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
          >
            + Post a need
          </Link>
        )}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {needs.map((need) => (
          <NeedCard key={need.id} need={need} allNeeds={needs} onChanged={load} hideAreaLink />
        ))}
      </div>
      {needs.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          No needs posted for this area yet.
        </p>
      )}
    </div>
  );
}
