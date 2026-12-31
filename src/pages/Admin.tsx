import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { fetchAreas, fetchNeeds, fetchAllOffers, computeStats, updateNeedStatus, recomputeNeedStatus, clearDispute, deleteNeed, deleteOffer, postNeed, createArea, getDemoProfile } from '../lib/data';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { DEMO_PROFILES } from '../lib/demoData';
import { DISTRICTS } from '../lib/districts';
import { areaCoverage } from '../lib/priority';
import type { Area, Need, NeedCategory, NeedStatus, Offer, Profile, Role } from '../lib/types';
import { CATEGORY_LABELS, DISASTER_LABELS, STATUS_LABELS } from '../lib/types';
import bdDistricts from '../data/bd-districts.json';

// District centre for a new forecast area (mirrors PostNeed's
// districtCentre — kept local because PostNeed.tsx is another agent's
// file). The map data uses the old spellings (Comilla, Barisal...), so
// the alias map translates the normalised district names back.
const FORECAST_REVERSE_ALIAS: Record<string, string> = {
  Cumilla: 'Comilla',
  Barishal: 'Barisal',
  Bogura: 'Bogra',
  Jashore: 'Jessore',
  Chattogram: 'Chittagong',
};

function forecastDistrictCentre(district: string): [number, number] {
  const raw = FORECAST_REVERSE_ALIAS[district] ?? district;
  type Ring = [number, number][];
  type Polygon = Ring[];
  const feature = (
    bdDistricts as unknown as {
      features: { properties: { ADM2_EN?: string }; geometry: { type: string; coordinates: Polygon | Polygon[] } }[];
    }
  ).features.find((f) => f.properties.ADM2_EN === raw);
  if (!feature) return [23.9, 90.4];
  // Average every point of every ring — good enough for a starting pin.
  const polys: Polygon[] =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates as Polygon]
      : (feature.geometry.coordinates as Polygon[]);
  let lat = 0;
  let lng = 0;
  let n = 0;
  for (const poly of polys) {
    for (const ring of poly) {
      for (const [x, y] of ring) {
        lng += x;
        lat += y;
        n += 1;
      }
    }
  }
  return n > 0 ? [lat / n, lng / n] : [23.9, 90.4];
}

export default function Admin() {
  const { profile } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<'all' | NeedStatus>('all');
  const [search, setSearch] = useState('');
  // Admin Users list (read-only): every profile, with a role filter.
  // No phone or email in the table — the profile page shows those to
  // logged-in users, so each row links there instead.
  const [users, setUsers] = useState<Profile[]>([]);
  const [userRole, setUserRole] = useState<'all' | Role>('all');

  // FairShare Anticipatory Mode (migrate-v10): an admin-only form that
  // creates a need BEFORE a disaster arrives, so NGOs can pre-commit.
  // There is no live forecast feed — the basis is required, and the card
  // always shows "Forecast — not yet confirmed".
  const [fcDistrict, setFcDistrict] = useState('Feni');
  const [fcUpazila, setFcUpazila] = useState('Sadar');
  const [fcCategory, setFcCategory] = useState<NeedCategory>('food');
  const [fcItem, setFcItem] = useState('');
  // The quantity is a STRING, not a number — the same Number() rewrite
  // the commit and post-a-need inputs had: Number(e.target.value)
  // silently turns "-1" into 1 and "1e3" into 1000. Digits only
  // (^[0-9]+$), at least 1; anything else shows an inline error and
  // blocks submit, and typed text is never rewritten.
  const [fcQuantity, setFcQuantity] = useState('100');
  const fcQtyDigits = /^[0-9]+$/.test(fcQuantity);
  const fcParsedQty = fcQtyDigits ? parseInt(fcQuantity, 10) : NaN;
  const fcQtyValid = fcQtyDigits && Number.isInteger(fcParsedQty) && fcParsedQty >= 1;
  const [fcUnit, setFcUnit] = useState('packets');
  const [fcBasis, setFcBasis] = useState('');
  const [fcBusy, setFcBusy] = useState(false);
  const [fcMessage, setFcMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, n, o, u] = await Promise.all([
        fetchAreas(),
        fetchNeeds(),
        fetchAllOffers(),
        // The "read profiles" RLS policy lets any logged-in user read
        // every profile row, so no migration is needed for this list.
        // Demo mode has no database — use the seed profiles, overlaid
        // with any edits kept in the demo-profiles store.
        isSupabaseConfigured && supabase
          ? supabase
              .from('profiles')
              .select('*')
              .order('created_at')
              .then(({ data, error }) => {
                if (error) throw error;
                return (data ?? []) as Profile[];
              })
          : Promise.resolve(DEMO_PROFILES.map((p) => getDemoProfile(p.id) ?? p)),
      ]);
      setAreas(a);
      setNeeds(n);
      setOffers(o);
      setUsers(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the admin board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: refresh the board every 30s, same as the Dashboard, so the
  // Admin view never goes stale while relief work is happening — without
  // this, Admin showed a frozen mount-time snapshot (BUG-V08/V09/V10)
  // while the board kept updating.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = window.setInterval(() => {
      load();
    }, 30000);
    return () => window.clearInterval(id);
  }, [load]);

  const stats = useMemo(
    () => (areas.length ? computeStats(areas, needs, offers) : null),
    [areas, needs, offers],
  );

  const verifiedDeliveries = useMemo(
    () => needs.filter((n) => n.verified).length,
    [needs],
  );

  // BUG 12: the tile used to sum remaining only over status === 'open',
  // while the Dashboard cards render "X still needed" for every need with
  // remaining > 0 — the 1,500 gap was exactly the Blankets need, stored
  // 'committed' with 1,500 still needed. Align the metric with the set the
  // cards sum: every need that is not delivered and not closed.
  const unmetDemand = useMemo(
    () =>
      needs
        .filter((n) => n.status !== 'delivered' && n.status !== 'closed')
        .reduce((sum, n) => sum + n.quantity - (n.offers ?? []).reduce((s, o) => s + o.quantity, 0), 0),
    [needs],
  );

  // Admin search + status filter (BUG 44): the search matches the need
  // title, district or upazila (case-insensitive substring) and combines
  // with the status filter — both apply. There was no status filter on
  // this list before; it uses the same options as the Dashboard's.
  const filteredNeeds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return needs.filter(
      (n) =>
        (adminStatus === 'all' || n.status === adminStatus) &&
        (q === '' ||
          n.item.toLowerCase().includes(q) ||
          (n.area?.district ?? '').toLowerCase().includes(q) ||
          (n.area?.upazila ?? '').toLowerCase().includes(q)),
    );
  }, [needs, adminStatus, search]);

  // Users list, filtered by role. Read-only — no edits, role changes
  // or deletes here.
  const filteredUsers = useMemo(
    () => (userRole === 'all' ? users : users.filter((u) => u.role === userRole)),
    [users, userRole],
  );

  const handleClose = async (need: Need) => {
    // Closing a need that still has unmet demand, or delivered-but-unverified
    // offers, silently bypasses both: the remaining demand leaves the open
    // board, and a delivery the community has not confirmed yet stops
    // showing as outstanding. So ask first and spell out what closing
    // gives up. This is a safeguard, not a block — admins legitimately
    // close duplicates or needs resolved outside the platform. Every
    // close asks — even a need with no offers at all, which used to
    // close silently (Baby food, friend re-test 16:07). (Per-offer
    // confirmation still works on a closed need's
    // delivered offers — closing does not block it — but the need itself
    // leaves the open board, so the poster may never get to it.)
    if (need.status !== 'closed') {
      const needOffers = need.offers ?? [];
      const remaining =
        need.quantity - needOffers.reduce((s, o) => s + o.quantity, 0);
      const deliveredQty = needOffers
        .filter((o) => o.status === 'delivered')
        .reduce((s, o) => s + o.quantity, 0);
      // BUG 19: a delivered need used to close with no confirmation at
      // all — closing drops it from the Delivered filter and the
      // delivered count (the header counts raw status), even though the
      // card still shows a "Delivered" pill. Ask first and spell that
      // out. Still a safeguard, not a block: closing stays allowed.
      // BUG 38: same gap for a fully-covered committed need — remaining
      // is 0 and no offer is delivered yet, so none of the three checks
      // above fires and Close used to run silently. An in-transit need
      // with remaining 0 has the same shape (all units on their way),
      // so it gets the dialog too. Gated on remaining === 0, not just
      // the status: the seed Blankets row is 'committed' with 1,500
      // still needed (V06 anomaly), and calling that "fully covered"
      // would be wrong — it already gets the dialog from remaining > 0.
      const fullyCovered =
        remaining === 0 &&
        (need.status === 'committed' || need.status === 'in_transit');
      // HIGH regression (friend re-test 16:07): the dialog used to be
      // gated on the need having offers, so a need with no offers at
      // all (e.g. Baby food) closed instantly with no dialog — one
      // misclick closes a live need. Close ALWAYS asks now. The reasons
      // below stay contextual; a need with nothing to warn about gets
      // a plain confirmation instead of silence.
      const reasons: string[] = [];
      if (remaining > 0) {
        reasons.push(`${remaining.toLocaleString()} ${need.unit} still needed`);
      }
      if (deliveredQty > 0 && !need.verified) {
        reasons.push(
          `${deliveredQty.toLocaleString()} delivered ${need.unit} not yet community-verified`,
        );
      }
      if (need.status === 'delivered') {
        reasons.push('closing hides this delivered need from the Delivered filter and the delivered count');
      }
      if (fullyCovered) {
        reasons.push('fully covered — closing hides it from the board');
      }
      const ok = window.confirm(
        reasons.length > 0
          ? `Close "${need.item}"? ${reasons.join('; ')}. ${
              need.status === 'delivered'
                ? 'The delivery record and verification stay, but the need leaves the Delivered filter and the delivered count. You can reopen it later.'
                : fullyCovered
                  ? 'The offers stay, but the need leaves the board. You can reopen it later.'
                  : 'Closing hides the remaining demand from the board. You can reopen it later.'
            }`
          : `Close "${need.item}"? The need leaves the board. You can reopen it later.`,
      );
      if (!ok) return;
    }
    setBusyId(need.id);
    try {
      // BUG-V33: Reopen must recompute the status from the need's offers
      // instead of blindly writing 'open' — a fully delivered + verified
      // need reopened must come back as 'delivered', a fully committed one
      // as 'committed'. Same rule the update_offer_status RPC and the demo
      // offer flow already use (recomputeNeedStatus). The need is passed
      // with status 'open' because recompute treats 'closed' as terminal
      // and would return 'closed' for the need being reopened. Close is
      // unchanged: 'closed' is the intended terminal admin state.
      // updateNeedStatus only writes { status }, so verified is preserved.
      const target =
        need.status === 'closed'
          ? recomputeNeedStatus({ ...need, status: 'open' }, need.offers ?? [])
          : 'closed';
      await updateNeedStatus(need.id, target);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the need.');
    } finally {
      setBusyId(null);
    }
  };

  // A disputed offer stays disputed until an admin clears it — only
  // then can the poster confirm it (or report it missing again).
  const handleClearDispute = async (offer: Offer) => {
    if (!profile) return;
    setBusyId(offer.id);
    try {
      await clearDispute(offer.id, profile);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear the dispute.');
    } finally {
      setBusyId(null);
    }
  };

  // Admin delete (migrate-v11, bug 44): a wrong need goes with all its
  // offers, a wrong offer goes alone. Both ask first — deletion cannot
  // be undone. The offer delete recomputes the need's status from its
  // remaining offers (same helper as Reopen), so load() below returns
  // the correct status: deleting the only offer on a committed need
  // puts it back to Open, never a stale status.
  const handleDeleteNeed = async (need: Need) => {
    if (!profile) return;
    const count = (need.offers ?? []).length;
    const ok = window.confirm(
      `Delete "${need.item}" and its ${count} offer${count === 1 ? '' : 's'}? This cannot be undone.`,
    );
    if (!ok) return;
    setBusyId(need.id);
    try {
      await deleteNeed(need.id, profile);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the need.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteOffer = async (offer: Offer) => {
    if (!profile) return;
    const ok = window.confirm('Delete this offer? This cannot be undone.');
    if (!ok) return;
    setBusyId(offer.id);
    try {
      await deleteOffer(offer.id, profile);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the offer.');
    } finally {
      setBusyId(null);
    }
  };

  // FairShare Anticipatory Mode (migrate-v10): create a forecast need.
  // The basis is what makes a forecast honest — without it the form
  // cannot submit (the input is also `required`; this is the backstop).
  const handleCreateForecast = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!fcBasis.trim()) {
      setFcMessage('Say how this was predicted — a forecast need cannot be created without a stated basis.');
      return;
    }
    if (!fcItem.trim() || !fcQtyValid) {
      setFcMessage('Give the forecast need a name and a quantity of at least 1.');
      return;
    }
    setFcBusy(true);
    setFcMessage(null);
    try {
      // Use an existing area in the district when there is one (prefer
      // the same upazila); otherwise create a forecast area for it. A
      // forecast area has no known affected families yet, so it starts
      // at 0 — the estimate belongs in the basis text, not the count.
      let area = areas.find((a) => a.district === fcDistrict && a.upazila === fcUpazila)
        ?? areas.find((a) => a.district === fcDistrict);
      if (!area) {
        const [lat, lng] = forecastDistrictCentre(fcDistrict);
        area = await createArea({
          district: fcDistrict,
          upazila: fcUpazila,
          village: null,
          disaster_type: 'flood',
          severity: 'moderate',
          families_affected: 0,
          lat,
          lng,
        });
      }
      await postNeed(
        {
          area_id: area.id,
          category: fcCategory,
          item: fcItem.trim(),
          quantity: fcParsedQty,
          unit: fcUnit.trim() || 'packets',
          urgency: 'high',
          is_predicted: true,
          predicted_basis: fcBasis.trim(),
        },
        profile,
      );
      setFcMessage(`Forecast need "${fcItem.trim()}" created for ${fcDistrict} — it shows as "Forecast — not yet confirmed" until the disaster arrives.`);
      setFcItem('');
      setFcBasis('');
      await load();
    } catch (err) {
      setFcMessage(err instanceof Error ? err.message : 'Could not create the forecast need.');
    } finally {
      setFcBusy(false);
    }
  };

  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading admin board…</p>;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-stone-900">Admin dashboard</h1>
      <p className="mt-1 text-sm text-stone-600">
        Close or reopen needs, and watch the impact. Demo data — synthetic.
      </p>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {stats && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Areas affected', value: stats.areasAffected },
            { label: 'Families affected', value: stats.familiesAffected },
            { label: 'Needs open', value: stats.needsOpen },
            { label: 'Needs committed', value: stats.needsMatched },
            { label: 'Needs delivered', value: stats.needsDelivered },
            { label: 'Active NGOs', value: stats.activeNgos },
          ].map((t) => (
            <div key={t.label} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold text-stone-900">{t.value.toLocaleString()}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">{t.label}</p>
            </div>
          ))}
        </div>
      )}
      {stats && (
        <p className="mt-2 text-xs text-stone-500">
          Open = still needs help · Committed = promised or on its way · Delivered = received.
          The three add up to every need on the board — closed needs are not in these counts.
        </p>
      )}

      <h2 className="mt-8 text-xl font-bold text-stone-900">Partnership impact</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-2xl font-bold text-stone-900">{stats?.activeNgos ?? 0}</p>
          <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            NGOs &amp; groups working together
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-2xl font-bold text-stone-900">{verifiedDeliveries}</p>
          <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            Deliveries verified by communities
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-2xl font-bold text-stone-900">{unmetDemand.toLocaleString()}</p>
          <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            Units of unmet demand remaining
          </p>
        </div>
      </div>

      <h2 className="mt-8 text-xl font-bold text-stone-900">Affected areas</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-4 py-3">Area</th>
              <th className="px-4 py-3">Disaster</th>
              <th className="px-4 py-3">Severity</th>
              <th className="px-4 py-3">Families</th>
              <th className="px-4 py-3">Needs</th>
              <th className="px-4 py-3">Coverage</th>
            </tr>
          </thead>
          <tbody>
            {areas.map((a) => (
              <tr key={a.id} className="border-b border-stone-100 last:border-0">
                <td className="px-4 py-3 font-semibold text-stone-900">
                  {a.district} — {a.upazila}
                </td>
                <td className="px-4 py-3 text-stone-600">{DISASTER_LABELS[a.disaster_type]}</td>
                <td className="px-4 py-3 capitalize text-stone-600">{a.severity}</td>
                <td className="px-4 py-3 text-stone-600">{a.families_affected.toLocaleString()}</td>
                <td className="px-4 py-3 text-stone-600">
                  {needs.filter((n) => n.area_id === a.id).length}
                </td>
                <td className="px-4 py-3 font-semibold text-amber-700">
                  {areaCoverage(a.id, needs).pct}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-8 text-xl font-bold text-stone-900">Create forecast need</h2>
      <p className="mt-1 text-sm text-stone-600">
        FairShare Anticipatory Mode — create a need{' '}
        <span className="font-semibold">before</span>{' '}a disaster arrives, so NGOs can
        pre-commit. There is no live forecast feed: every forecast need must state its
        basis, and its card always shows &ldquo;Forecast — not yet confirmed&rdquo;.
      </p>
      <form onSubmit={handleCreateForecast} className="mt-3 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">District</span>
            <select value={fcDistrict} onChange={(e) => setFcDistrict(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Upazila</span>
            <input type="text" value={fcUpazila} onChange={(e) => setFcUpazila(e.target.value)} placeholder="Sadar" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Category</span>
            <select value={fcCategory} onChange={(e) => setFcCategory(e.target.value as NeedCategory)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
              {(Object.keys(CATEGORY_LABELS) as NeedCategory[]).map((c) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Item</span>
            <input type="text" value={fcItem} onChange={(e) => setFcItem(e.target.value)} placeholder="e.g. Dry food packets" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" required />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Quantity</span>
            <input type="text" inputMode="numeric" autoComplete="off" value={fcQuantity} onChange={(e) => setFcQuantity(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" required />
            {!fcQtyValid && (
              <span className="mt-1 block text-xs text-red-700">
                Enter a whole number of at least 1, using digits only — no minus sign, decimals or letters.
              </span>
            )}
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Unit</span>
            <input type="text" value={fcUnit} onChange={(e) => setFcUnit(e.target.value)} placeholder="packets" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" required />
          </label>
        </div>
        <label className="block">
          <span className="text-xs font-semibold text-stone-600">Basis — how was this predicted? (required)</span>
          <input
            type="text"
            value={fcBasis}
            onChange={(e) => setFcBasis(e.target.value)}
            placeholder="e.g. FFWC forecast: Jamuna rising, 10-day outlook"
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
            required
          />
        </label>
        {fcMessage && <p className="text-sm text-stone-700">{fcMessage}</p>}
        <button
          type="submit"
          disabled={fcBusy || !fcQtyValid}
          className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          {fcBusy ? 'Creating…' : 'Create forecast need'}
        </button>
      </form>

      <h2 className="mt-8 text-xl font-bold text-stone-900">All needs</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search needs</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search needs — title, district, upazila…"
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="sr-only">Status</span>
          <select
            value={adminStatus}
            onChange={(e) => setAdminStatus(e.target.value as 'all' | NeedStatus)}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="committed">Committed</option>
            <option value="in_transit">In transit</option>
            <option value="delivered">Delivered</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <p className="text-sm text-stone-600">
          {filteredNeeds.length === needs.length
            ? `${needs.length} needs shown`
            : `${filteredNeeds.length} of ${needs.length} needs shown`}
        </p>
      </div>
      <div className="mt-3 space-y-3">
        {filteredNeeds.map((n) => (
          <div key={n.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                {CATEGORY_LABELS[n.category]}
              </p>
              <p className="font-bold text-stone-900">{n.item}</p>
              <p className="text-sm text-stone-600">
                {n.area ? `${n.area.district} — ${n.area.upazila}` : ''} · {n.quantity.toLocaleString()} {n.unit} ·{' '}
                {STATUS_LABELS[n.status]} · {(n.offers ?? []).length} offer(s)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => handleClose(n)}
                disabled={busyId === n.id}
                className="rounded-lg border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                {n.status === 'closed' ? 'Reopen need' : 'Close need'}
              </button>
              <button
                onClick={() => handleDeleteNeed(n)}
                disabled={busyId === n.id}
                className="rounded-lg border border-red-300 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
        {filteredNeeds.length === 0 && (
          <p className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
            No needs match this search or filter.
          </p>
        )}
      </div>

      <h2 className="mt-8 text-xl font-bold text-stone-900">All offers</h2>
      <div className="mt-3 space-y-2">
        {offers.map((o) => {
          // BUG-12-01: the list used to hardcode "units" for every quantity
          // and never named the need, so rows for different needs (and
          // different units) were indistinguishable. Join each offer to its
          // need and show the need's own unit + title.
          const need = needs.find((n) => n.id === o.need_id);
          return (
            <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600 shadow-sm">
              <p>
                <Link
                  to={`/profile/${o.offered_by}`}
                  className="font-semibold text-stone-900 hover:text-emerald-700 hover:underline"
                >
                  {o.org_name}
                </Link>{' '}
                — {o.quantity.toLocaleString()} {need ? need.unit : 'units'}
                {need ? (
                  <>
                    {' '}for &ldquo;{need.item}&rdquo;
                  </>
                ) : (
                  ' · need not found'
                )}{' '}
                · <span className="capitalize">{o.status.replace('_', ' ')}</span>
                {o.note ? ` — ${o.note}` : ''}
                {o.confirmed && (
                  <span className="ml-1.5 rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">
                    ✓ Received
                  </span>
                )}
                {o.dispute_reason && (
                  <span className="ml-1.5 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                    Disputed: {o.dispute_reason}
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {o.dispute_reason && (
                  <button
                    onClick={() => handleClearDispute(o)}
                    disabled={busyId === o.id}
                    className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Clear dispute
                  </button>
                )}
                <button
                  onClick={() => handleDeleteOffer(o)}
                  disabled={busyId === o.id}
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
        {offers.length === 0 && (
          <p className="text-sm text-stone-500">No offers yet.</p>
        )}
      </div>

      <h2 className="mt-8 text-xl font-bold text-stone-900">Users</h2>
      <p className="mt-1 text-sm text-stone-600">
        Everyone on the platform, by role. Read-only — contact details live on each profile page, not here.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="block">
          <span className="sr-only">Role</span>
          <select
            value={userRole}
            onChange={(e) => setUserRole(e.target.value as 'all' | Role)}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="all">All roles</option>
            <option value="community">Community</option>
            <option value="ngo">NGO</option>
            <option value="donor">Donor</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <p className="text-sm text-stone-600">
          {filteredUsers.length === users.length
            ? `${users.length} users shown`
            : `${filteredUsers.length} of ${users.length} users shown`}
        </p>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">District</th>
              <th className="px-4 py-3">Profile</th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map((u) => (
              <tr key={u.id} className="border-b border-stone-100 last:border-0">
                <td className="px-4 py-3">
                  <span className="font-semibold text-stone-900">{u.org_name ?? u.name}</span>
                  {u.org_name && u.org_name !== u.name && (
                    <span className="block text-xs text-stone-500">{u.name}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold capitalize text-emerald-800">
                    {u.role}
                  </span>
                </td>
                <td className="px-4 py-3 text-stone-600">{u.district ?? '—'}</td>
                <td className="px-4 py-3">
                  <Link
                    to={`/profile/${u.id}`}
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    View profile
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filteredUsers.length === 0 && (
          <p className="p-6 text-center text-sm text-stone-500">No users match this filter.</p>
        )}
      </div>
    </div>
  );
}
