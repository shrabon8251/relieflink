import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAreas, fetchNeeds, fetchAllOffers, computeStats } from '../lib/data';
import { areaCoverage } from '../lib/priority';
import { CATEGORY_LABELS, DISASTER_LABELS, SEVERITY_LABELS, areaLabel } from '../lib/types';
import type { Area, Need, Offer, NeedCategory } from '../lib/types';

// Public impact page (/impact): what relief has actually arrived, computed
// live from the same needs / offers / areas the Dashboard reads. Nothing
// here is hardcoded — the live board carries QA rows as well as seed rows,
// and this page shows whatever the board holds. No phone number or email
// appears anywhere on this page: partners are named by organisation only.

// Quantities are never added across units: 200 kits + 5,000 tablets is
// not "5,200" of anything. Group quantities by unit within each status.
function qtyByUnit(offers: Offer[], needsById: Map<string, Need>): { unit: string; qty: number }[] {
  const byUnit = new Map<string, number>();
  for (const o of offers) {
    const need = needsById.get(o.need_id);
    if (!need) continue;
    byUnit.set(need.unit, (byUnit.get(need.unit) ?? 0) + o.quantity);
  }
  return [...byUnit.entries()]
    .map(([unit, qty]) => ({ unit, qty }))
    .sort((a, b) => b.qty - a.qty);
}

function qtyText(parts: { unit: string; qty: number }[]): string {
  return parts.map((p) => `${p.qty.toLocaleString()} ${p.unit}`).join(' · ');
}

interface PartnerRow {
  org: string;
  offerCount: number;
  needCount: number;
  districts: string[];
  deliveredOffers: number;
  committed: { unit: string; qty: number }[];
  inTransit: { unit: string; qty: number }[];
  delivered: { unit: string; qty: number }[];
}

export default function Impact() {
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, n, o] = await Promise.all([fetchAreas(), fetchNeeds(), fetchAllOffers()]);
      setAreas(a);
      setNeeds(n);
      setOffers(o);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the impact numbers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Same 30-second refresh as the Dashboard, so the numbers stay live.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = window.setInterval(() => {
      load();
    }, 30000);
    return () => window.clearInterval(id);
  }, [load]);

  // Headline stats use the same computation as the Dashboard
  // (computeStats), so the two pages can never disagree.
  const stats = useMemo(
    () => (areas.length ? computeStats(areas, needs, offers) : null),
    [areas, needs, offers],
  );

  const needsById = useMemo(() => new Map(needs.map((n) => [n.id, n])), [needs]);

  // "Families in fully covered areas" — the honest, computable version of
  // "families reached": families in areas where every posted need is
  // matched. An area with an open need does not count, even if some of
  // its needs are delivered.
  const familiesFullyCovered = useMemo(
    () =>
      areas
        .filter((a) => {
          const c = areaCoverage(a.id, needs);
          return c.total > 0 && c.pct === 100;
        })
        .reduce((sum, a) => sum + a.families_affected, 0),
    [areas, needs],
  );

  const verifiedCount = useMemo(() => needs.filter((n) => n.verified).length, [needs]);

  // One row per delivered need: what arrived, where, and from whom.
  // Only FULLY delivered needs are listed — status 'delivered', or
  // closed after the community verified it — the same definition as the
  // headline "Needs delivered" above and the Dashboard, so the list
  // count always equals the headline. A need with a partial delivery
  // still in progress (one offer delivered, another still committed)
  // appears on the board, not here.
  const deliveredRows = useMemo(() => {
    const rows: { need: Need; qty: number; orgs: string[] }[] = [];
    for (const n of needs) {
      if (n.status !== 'delivered' && !(n.status === 'closed' && n.verified === true)) continue;
      const deliveredQty = (n.offers ?? [])
        .filter((o) => o.status === 'delivered')
        .reduce((sum, o) => sum + o.quantity, 0);
      if (deliveredQty <= 0) continue;
      const orgs = [...new Set((n.offers ?? []).filter((o) => o.status === 'delivered').map((o) => o.org_name))];
      rows.push({ need: n, qty: deliveredQty, orgs });
    }
    return rows.sort((a, b) => b.need.created_at.localeCompare(a.need.created_at));
  }, [needs]);

  // One row per partner organisation (NGO or individual donor — the
  // section is "Partners", not "NGOs", because a donor is not an NGO).
  const partners = useMemo(() => {
    const byOrg = new Map<string, Offer[]>();
    for (const o of offers) {
      const list = byOrg.get(o.org_name) ?? [];
      list.push(o);
      byOrg.set(o.org_name, list);
    }
    const rows: PartnerRow[] = [];
    for (const [org, orgOffers] of byOrg) {
      const needIds = [...new Set(orgOffers.map((o) => o.need_id))];
      const districts = [
        ...new Set(
          needIds
            .map((id) => needsById.get(id)?.area_id)
            .map((areaId) => areas.find((a) => a.id === areaId)?.district)
            .filter((d): d is string => !!d),
        ),
      ].sort();
      rows.push({
        org,
        offerCount: orgOffers.length,
        needCount: needIds.length,
        districts,
        deliveredOffers: orgOffers.filter((o) => o.status === 'delivered').length,
        committed: qtyByUnit(orgOffers.filter((o) => o.status === 'committed'), needsById),
        inTransit: qtyByUnit(orgOffers.filter((o) => o.status === 'in_transit'), needsById),
        delivered: qtyByUnit(orgOffers.filter((o) => o.status === 'delivered'), needsById),
      });
    }
    // Most delivered offers first, then most offers — the biggest
    // contributors read first. Sorted by OFFER COUNT, never by summed
    // quantities: 300 sets + 5,000 tablets is not "5,300" of anything.
    return rows.sort(
      (a, b) =>
        b.deliveredOffers - a.deliveredOffers ||
        b.offerCount - a.offerCount ||
        a.org.localeCompare(b.org),
    );
  }, [offers, needsById, areas]);

  // Per-district coverage, same definition as AreaDetail and Admin
  // (areaCoverage) for the coverage % — but the matched / delivered /
  // open counts use the HEADLINE definitions (computeStats), so the
  // district rows sum exactly to the headline: matched counts committed
  // and in-transit needs only, delivered counts delivered or closed +
  // verified needs. areaCoverage's "matched" includes delivered needs,
  // which is why the list sum used to exceed the headline matched.
  const districtRows = useMemo(
    () =>
      areas.map((a) => {
        const c = areaCoverage(a.id, needs);
        const areaNeeds = needs.filter((n) => n.area_id === a.id);
        return {
          area: a,
          ...c,
          matched: areaNeeds.filter((n) => n.status === 'committed' || n.status === 'in_transit').length,
          open: areaNeeds.filter((n) => n.status === 'open').length,
          delivered: areaNeeds.filter(
            (n) => n.status === 'delivered' || (n.status === 'closed' && n.verified === true),
          ).length,
        };
      }),
    [areas, needs],
  );

  const categoryRows = useMemo(() => {
    const counts = (Object.keys(CATEGORY_LABELS) as NeedCategory[]).map((cat) => ({
      category: cat,
      label: CATEGORY_LABELS[cat],
      count: needs.filter((n) => n.category === cat).length,
    }));
    const max = Math.max(1, ...counts.map((c) => c.count));
    return { counts, max };
  }, [needs]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-stone-900">Relief impact</h1>
      <p className="mt-1 max-w-3xl text-sm text-stone-600">
        What relief has actually arrived — and where it is still needed. Every number
        below is computed from the live relief board, so it changes as NGOs commit
        supplies and communities confirm deliveries.
      </p>

      {loading && <p className="mt-8 text-sm text-stone-500">Loading impact numbers…</p>}
      {error && (
        <p className="mt-8 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      )}

      {!loading && !error && stats && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold text-stone-900">{familiesFullyCovered.toLocaleString()}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
                Families in fully covered areas
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold text-stone-900">{stats.needsDelivered.toLocaleString()}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
                Needs delivered
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold text-stone-900">{verifiedCount.toLocaleString()}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
                Needs verified by the community
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold text-stone-900">{partners.length.toLocaleString()}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
                Active partners
              </p>
            </div>
          </div>
          <p className="mt-3 text-sm text-stone-600">
            {stats.needsMatched} of {needs.length} needs matched · {stats.needsDelivered} delivered · {stats.needsOpen} still open ·{' '}
            {stats.areasAffected} areas affected · {stats.familiesAffected.toLocaleString()} families affected in total.
          </p>

          <section className="mt-10">
            <h2 className="text-xl font-bold text-stone-900">Delivered so far</h2>
            <p className="mt-1 text-sm text-stone-600">
              Relief the community has confirmed as received — one line per need, with the
              quantity in its own unit.
            </p>
            {deliveredRows.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No deliveries confirmed yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {deliveredRows.map(({ need, qty, orgs }) => (
                  <li
                    key={need.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm"
                  >
                    <div>
                      <p className="font-semibold text-stone-900">
                        {need.item} — {qty.toLocaleString()} {need.unit}
                      </p>
                      <p className="text-sm text-stone-600">
                        {need.area ? areaLabel(need.area) : ''} · by {orgs.join(', ')}
                      </p>
                    </div>
                    {need.verified && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        Verified by the community
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-10">
            <h2 className="text-xl font-bold text-stone-900">Partners</h2>
            <p className="mt-1 text-sm text-stone-600">
              NGOs and individual donors who have committed relief through ReliefLink.
              Quantities are shown per unit — kits, tablets and pieces are never added
              together.
            </p>
            {partners.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No offers yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                      <th className="px-4 py-3 font-semibold">Partner</th>
                      <th className="px-4 py-3 font-semibold">Offers</th>
                      <th className="px-4 py-3 font-semibold">Needs covered</th>
                      <th className="px-4 py-3 font-semibold">Districts served</th>
                      <th className="px-4 py-3 font-semibold">Committed</th>
                      <th className="px-4 py-3 font-semibold">In transit</th>
                      <th className="px-4 py-3 font-semibold">Delivered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partners.map((p) => (
                      <tr key={p.org} className="border-b border-stone-100 last:border-0">
                        <td className="px-4 py-3 font-semibold text-stone-900"><Link to={`/partners/${encodeURIComponent(p.org)}`} className="text-emerald-700 hover:underline">{p.org}</Link></td>
                        <td className="px-4 py-3 text-stone-700">{p.offerCount}</td>
                        <td className="px-4 py-3 text-stone-700">{p.needCount}</td>
                        <td className="px-4 py-3 text-stone-700">{p.districts.join(', ') || '—'}</td>
                        <td className="px-4 py-3 text-stone-700">{p.committed.length ? qtyText(p.committed) : '—'}</td>
                        <td className="px-4 py-3 text-stone-700">{p.inTransit.length ? qtyText(p.inTransit) : '—'}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-800">{p.delivered.length ? qtyText(p.delivered) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mt-10">
            <h2 className="text-xl font-bold text-stone-900">Coverage by district</h2>
            <p className="mt-1 text-sm text-stone-600">
              Share of needs already matched in each affected area — the same coverage
              the area pages show.
            </p>
            <ul className="mt-4 space-y-3">
              {districtRows.map((row) => (
                <li
                  key={row.area.id}
                  className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-stone-900">
                      {areaLabel(row.area)}{' '}
                      <span className="text-xs font-medium text-stone-500">
                        {DISASTER_LABELS[row.area.disaster_type]} · {SEVERITY_LABELS[row.area.severity]} ·{' '}
                        {row.area.families_affected.toLocaleString()} families
                      </span>
                    </p>
                    <p className="text-sm text-stone-700">
                      <span className="font-bold text-emerald-700">{row.pct}% covered</span>
                      {' '}({row.matched} matched · {row.delivered} delivered · {row.open} open of {row.total} needs)
                    </p>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-10">
            <h2 className="text-xl font-bold text-stone-900">Needs by category</h2>
            <p className="mt-1 text-sm text-stone-600">
              What communities are asking for, across all {needs.length} needs.
            </p>
            <ul className="mt-4 space-y-3">
              {categoryRows.counts.map((row) => (
                <li key={row.category} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 text-sm font-medium text-stone-700">{row.label}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="flex h-full items-center rounded-full bg-emerald-600 pl-2 text-xs font-semibold text-white"
                      style={{ width: `${Math.max(row.count > 0 ? 12 : 0, (row.count / categoryRows.max) * 100)}%` }}
                    >
                      {row.count > 0 ? row.count : ''}
                    </div>
                  </div>
                  <span className="w-16 shrink-0 text-right text-sm text-stone-600">
                    {row.count} {row.count === 1 ? 'need' : 'needs'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-10 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
            <h2 className="text-base font-bold text-emerald-900">SDG 17 — Partnerships for the Goals</h2>
            <p className="mt-1 text-sm text-emerald-900">
              Relief works when partners coordinate instead of duplicating each other.
              On this board, {partners.length} partners have committed relief across{' '}
              {[...new Set(partners.flatMap((p) => p.districts))].length} districts, and every
              offer is tracked from commit to confirmed delivery, so the same need is
              never covered twice.
            </p>
          </section>

          <p className="mt-8 text-xs text-stone-500">
            How these numbers are computed: coverage is the share of needs with committed
            relief (committed, in transit or delivered — or closed after the community
            verified delivery). “Families in fully covered areas” counts only areas where
            every posted need is matched. Needs still open are not counted as covered,
            even when part of their quantity is already committed. Matched counts
            committed and in-transit needs only; delivered needs are counted separately,
            so Open + Matched + Delivered never double-counts a need — the district
            rows and the delivered list use the same definitions as the headline, so
            their sums agree with it. Quantities are never added across units.
          </p>
        </>
      )}
    </div>
  );
}
