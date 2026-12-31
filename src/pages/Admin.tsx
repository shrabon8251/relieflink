import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { fetchAreas, fetchNeeds, fetchAllOffers, computeStats, updateNeedStatus, recomputeNeedStatus, clearDispute } from '../lib/data';
import { areaCoverage } from '../lib/priority';
import type { Area, Need, NeedStatus, Offer } from '../lib/types';
import { CATEGORY_LABELS, DISASTER_LABELS, STATUS_LABELS } from '../lib/types';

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

  const load = useCallback(async () => {
    try {
      const [a, n, o] = await Promise.all([fetchAreas(), fetchNeeds(), fetchAllOffers()]);
      setAreas(a);
      setNeeds(n);
      setOffers(o);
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

  const handleClose = async (need: Need) => {
    // Closing a need that still has unmet demand, or delivered-but-unverified
    // offers, silently bypasses both: the remaining demand leaves the open
    // board, and a delivery the community has not confirmed yet stops
    // showing as outstanding. So ask first and spell out what closing
    // gives up. This is a safeguard, not a block — admins legitimately
    // close duplicates or needs resolved outside the platform, and a
    // fully verified need or a need with no offers at all needs no extra
    // warning. (Per-offer confirmation still works on a closed need's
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
      if (
        needOffers.length > 0 &&
        (remaining > 0 || (deliveredQty > 0 && !need.verified) || need.status === 'delivered' || fullyCovered)
      ) {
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
          `Close "${need.item}"? ${reasons.join('; ')}. ${
            need.status === 'delivered'
              ? 'The delivery record and verification stay, but the need leaves the Delivered filter and the delivered count. You can reopen it later.'
              : fullyCovered
                ? 'The offers stay, but the need leaves the board. You can reopen it later.'
                : 'Closing hides the remaining demand from the board. You can reopen it later.'
          }`,
        );
        if (!ok) return;
      }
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
            <button
              onClick={() => handleClose(n)}
              disabled={busyId === n.id}
              className="rounded-lg border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              {n.status === 'closed' ? 'Reopen need' : 'Close need'}
            </button>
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
              {o.dispute_reason && (
                <button
                  onClick={() => handleClearDispute(o)}
                  disabled={busyId === o.id}
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Clear dispute
                </button>
              )}
            </div>
          );
        })}
        {offers.length === 0 && (
          <p className="text-sm text-stone-500">No offers yet.</p>
        )}
      </div>
    </div>
  );
}
