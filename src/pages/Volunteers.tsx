import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { DISTRICTS } from '../lib/districts';
import { fetchNeeds } from '../lib/data';
import {
  fetchAllJoins,
  fetchJoinsByVolunteer,
  fetchMyVolunteer,
  fetchVolunteers,
  joinNeed,
} from '../lib/volunteers';
import type { Volunteer, NeedVolunteer } from '../lib/volunteers';
import { areaLabel, CATEGORY_LABELS, STATUS_LABELS } from '../lib/types';
import type { Need } from '../lib/types';

// Volunteers (migrate-v09): who is offering help, and which open needs
// they can join. Logged-in only (the route is behind RequireAuth, and
// the read policies are authenticated-only) — no phone number here is
// ever shown to a logged-out visitor.
export default function Volunteers() {
  const { profile } = useAuth();
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [myVolunteer, setMyVolunteer] = useState<Volunteer | null>(null);
  const [myJoins, setMyJoins] = useState<NeedVolunteer[]>([]);
  const [allJoins, setAllJoins] = useState<NeedVolunteer[]>([]);
  const [district, setDistrict] = useState('All districts');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [vols, loadedNeeds, joins] = await Promise.all([
          fetchVolunteers(),
          fetchNeeds(),
          fetchAllJoins(),
        ]);
        if (!alive) return;
        setVolunteers(vols);
        setNeeds(loadedNeeds);
        setAllJoins(joins);
        if (profile) {
          const mine = await fetchMyVolunteer(profile.id);
          if (!alive) return;
          setMyVolunteer(mine);
          if (mine) setMyJoins(await fetchJoinsByVolunteer(mine.id));
          // Default the filter to the volunteer's own district, so the
          // needs list starts where they can actually help.
          if (mine?.district) setDistrict(mine.district);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load volunteers.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [profile]);

  const joinedNeedIds = new Set(myJoins.map((j) => j.need_id));
  const joinCountByNeed = new Map<string, number>();
  for (const j of allJoins) joinCountByNeed.set(j.need_id, (joinCountByNeed.get(j.need_id) ?? 0) + 1);

  const filteredVolunteers =
    district === 'All districts' ? volunteers : volunteers.filter((v) => v.district === district);

  // Only open needs can take volunteers — a delivered or closed need
  // has nobody left to help.
  const openNeeds = needs.filter((n) => n.status === 'open');
  const helpNeeds =
    district === 'All districts'
      ? openNeeds
      : openNeeds.filter((n) => n.area?.district === district);
  const myJoinedNeeds = needs.filter((n) => joinedNeedIds.has(n.id));

  const handleJoin = async (needId: string) => {
    if (!myVolunteer) return;
    setJoinError(null);
    setJoiningId(needId);
    try {
      const join = await joinNeed(needId, myVolunteer.id);
      setMyJoins((prev) => [...prev, join]);
      setAllJoins((prev) => [...prev, join]);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join. Please try again.');
    } finally {
      setJoiningId(null);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-600">Please log in to see the volunteers.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-500">Loading…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Volunteers</h1>
          <p className="mt-1 text-sm text-stone-600">
            People offering hands on the ground — {volunteers.filter((v) => v.available).length} available
            right now. Join a need in your district to help deliver relief.
          </p>
        </div>
        <Link
          to="/volunteers/signup"
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
        >
          {myVolunteer ? 'Update your volunteer profile' : 'Become a volunteer'}
        </Link>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <label className="mt-6 block max-w-xs">
        <span className="text-sm font-semibold text-stone-700">District</span>
        <select
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
        >
          <option value="All districts">All districts</option>
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>

      {myJoinedNeeds.length > 0 && (
        <div className="mt-6">
          <h2 className="text-lg font-bold text-stone-900">Needs you joined</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {myJoinedNeeds.map((n) => (
              <li key={n.id} className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
                <span className="font-semibold">{n.item}</span>
                {n.area ? ` — ${areaLabel(n.area)}` : ''} · {n.quantity.toLocaleString()} {n.unit} ·{' '}
                {STATUS_LABELS[n.status]}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2 className="mt-8 text-lg font-bold text-stone-900">
        Needs you can help with{district !== 'All districts' ? ` in ${district}` : ''}
      </h2>
      {joinError && <p className="mt-2 text-sm text-red-600">{joinError}</p>}
      {helpNeeds.length === 0 ? (
        <p className="mt-2 text-sm text-stone-600">
          No open needs{district !== 'All districts' ? ` in ${district}` : ''} right now.
        </p>
      ) : (
        <ul className="mt-3 grid gap-4 md:grid-cols-2">
          {helpNeeds.map((n) => {
            const joined = joinedNeedIds.has(n.id);
            const count = joinCountByNeed.get(n.id) ?? 0;
            return (
              <li key={n.id} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-stone-900">{n.item}</p>
                    <p className="text-sm text-stone-600">
                      {n.area ? areaLabel(n.area) : ''} · {CATEGORY_LABELS[n.category]} ·{' '}
                      {n.quantity.toLocaleString()} {n.unit}
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      {STATUS_LABELS[n.status]}
                      {count > 0 && ` · ${count} volunteer${count === 1 ? '' : 's'} joined`}
                    </p>
                  </div>
                  {joined ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      Joined ✓
                    </span>
                  ) : myVolunteer ? (
                    <button
                      type="button"
                      disabled={joiningId === n.id}
                      onClick={() => handleJoin(n.id)}
                      className="shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {joiningId === n.id ? 'Joining…' : 'Join as volunteer'}
                    </button>
                  ) : (
                    <Link
                      to="/volunteers/signup"
                      className="shrink-0 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                    >
                      Sign up to join
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="mt-8 text-lg font-bold text-stone-900">
        Volunteers{district !== 'All districts' ? ` in ${district}` : ''} ({filteredVolunteers.length})
      </h2>
      {filteredVolunteers.length === 0 ? (
        <p className="mt-2 text-sm text-stone-600">
          No volunteers{district !== 'All districts' ? ` in ${district}` : ''} yet.
        </p>
      ) : (
        <ul className="mt-3 grid gap-4 md:grid-cols-2">
          {filteredVolunteers.map((v) => (
            <li key={v.id} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-stone-900">{v.name}</p>
                  <p className="text-sm text-stone-600">
                    {v.district}
                    {v.upazila ? ` — ${v.upazila}` : ''}
                  </p>
                  {v.skills && <p className="mt-1 text-sm text-stone-700">Skills: {v.skills}</p>}
                  <a href={`tel:${v.phone}`} className="mt-1 block text-sm font-medium text-emerald-700 hover:underline">
                    {v.phone}
                  </a>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    v.available ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  {v.available ? 'Available' : 'Not available'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
