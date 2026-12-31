import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchAreas, fetchNeeds, fetchAllOffers } from '../lib/data';
import { computeOrgReliability } from '../lib/reliability';
import { STATUS_LABELS, areaLabel } from '../lib/types';
import type { Area, Need, Offer } from '../lib/types';

// Public partner profile (/partners/:org): one organisation's delivery
// track record, computed live from the offers and needs on the board.
// Nothing is hardcoded — the page shows whatever the board holds for
// that org, including nothing at all ("No deliveries recorded yet").
// No phone number or email appears anywhere here: the page never reads
// profiles, only org names on offers.
//
// Rates are confirmed / delivered and disputed / delivered. When an org
// has no deliveries yet the rates show "—", not 0% — 0% would wrongly
// imply failed deliveries. Quantities stay grouped by unit (kits,
// tablets and pieces are never added together).

function pct(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

export default function PartnerProfile() {
  const { org } = useParams<{ org: string }>();
  const orgName = org ? decodeURIComponent(org) : '';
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
      setError(err instanceof Error ? err.message : 'Could not load this partner profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const reliability = useMemo(
    () => (offers.length ? computeOrgReliability(orgName, offers, needs, areas) : null),
    [orgName, offers, needs, areas],
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-500">Loading partner profile…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="text-2xl font-bold text-stone-900">{orgName || 'Partner'}</h1>
        <p className="mt-2 text-sm text-red-700">{error}</p>
        <Link to="/impact" className="mt-4 inline-block font-semibold text-emerald-700">
          ← Back to Impact
        </Link>
      </div>
    );
  }

  // The org name comes from the URL, so it can be anything — including an
  // org with no offers. That is an honest empty state, not an error.
  if (!reliability) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <Link to="/impact" className="text-sm font-semibold text-emerald-700">
          ← Back to Impact
        </Link>
        <h1 className="mt-4 text-2xl font-bold text-stone-900">{orgName}</h1>
        <p className="mt-2 text-sm text-stone-600">
          No offers from this partner yet. Nothing has been committed, delivered or confirmed —
          the record below will fill in as soon as this partner commits relief.
        </p>
      </div>
    );
  }

  const r = reliability;
  const tiles = [
    { label: 'Offers made', value: String(r.totalOffers) },
    { label: 'Deliveries completed', value: String(r.deliveredCount) },
    {
      label: 'Confirmation rate',
      value: pct(r.confirmationRate),
      note:
        r.confirmationRate === null
          ? 'No deliveries yet'
          : `${r.confirmedCount} of ${r.deliveredCount} delivered confirmed by the community`,
    },
    {
      label: 'Dispute rate',
      value: pct(r.disputeRate),
      note:
        r.disputeRate === null
          ? 'No deliveries yet'
          : `${r.disputedCount} of ${r.deliveredCount} delivered disputed`,
    },
    {
      label: 'Districts served',
      value: String(r.districts.length),
      note: r.districts.join(', ') || '—',
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link to="/impact" className="text-sm font-semibold text-emerald-700">
        ← Back to Impact
      </Link>
      <h1 className="mt-4 text-2xl font-bold text-stone-900">{r.org}</h1>
      <p className="mt-1 text-sm text-stone-600">
        Delivery track record, computed live from the relief board. Confirmation rate is
        confirmed deliveries ÷ delivered offers; dispute rate is disputed ÷ delivered. Rates
        show “—” until the first delivery — 0% would wrongly imply failed deliveries.
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-2xl font-bold text-stone-900">{t.value}</p>
            <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{t.label}</p>
            {t.note ? <p className="mt-1 text-xs text-stone-600">{t.note}</p> : null}
          </div>
        ))}
      </div>

      <section className="mt-10">
        <h2 className="text-xl font-bold text-stone-900">Committed vs delivered</h2>
        <p className="mt-1 text-sm text-stone-600">
          Quantities are shown per unit — kits, tablets and pieces are never added together.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Committed (not yet delivered)</p>
            <p className="mt-1 text-sm font-semibold text-stone-900">
              {r.committedByUnit.length
                ? r.committedByUnit.map((q) => `${q.qty.toLocaleString()} ${q.unit}`).join(' · ')
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Delivered</p>
            <p className="mt-1 text-sm font-semibold text-emerald-800">
              {r.deliveredByUnit.length
                ? r.deliveredByUnit.map((q) => `${q.qty.toLocaleString()} ${q.unit}`).join(' · ')
                : '—'}
            </p>
          </div>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-bold text-stone-900">By district</h2>
        {r.byDistrict.length === 0 ? (
          <p className="mt-3 text-sm text-stone-500">No districts served yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                  <th className="px-4 py-3 font-semibold">District</th>
                  <th className="px-4 py-3 font-semibold">Offers</th>
                  <th className="px-4 py-3 font-semibold">Delivered</th>
                  <th className="px-4 py-3 font-semibold">Confirmed</th>
                  <th className="px-4 py-3 font-semibold">Disputed</th>
                </tr>
              </thead>
              <tbody>
                {r.byDistrict.map((d) => (
                  <tr key={d.district} className="border-b border-stone-100 last:border-0">
                    <td className="px-4 py-3 font-semibold text-stone-900">{d.district}</td>
                    <td className="px-4 py-3 text-stone-700">{d.offers}</td>
                    <td className="px-4 py-3 text-stone-700">{d.delivered}</td>
                    <td className="px-4 py-3 text-stone-700">{d.confirmed}</td>
                    <td className="px-4 py-3 text-stone-700">{d.disputed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-bold text-stone-900">Offer history</h2>
        <p className="mt-1 text-sm text-stone-600">Newest first. Confirmed means the community confirmed receipt.</p>
        {r.history.length === 0 ? (
          <p className="mt-3 text-sm text-stone-500">No offers yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {r.history.map(({ offer, need }) => (
              <li key={offer.id} className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-stone-900">
                    {need ? need.item : 'Unknown need'} — {offer.quantity.toLocaleString()}{' '}
                    {need ? need.unit : ''}
                  </p>
                  <span className="text-sm font-semibold text-stone-700">{STATUS_LABELS[offer.status]}</span>
                </div>
                <p className="mt-1 text-sm text-stone-600">
                  {need && need.area ? areaLabel(need.area) : 'Unknown area'}
                  {offer.note ? ` · ${offer.note}` : ''}
                </p>
                <p className="mt-1 text-sm">
                  {offer.confirmed ? (
                    <span className="font-semibold text-emerald-700">✓ Confirmed received</span>
                  ) : offer.dispute_reason ? (
                    <span className="font-semibold text-amber-700">
                      ⚠ Disputed{offer.dispute_reason ? ` — ${offer.dispute_reason}` : ''}
                    </span>
                  ) : offer.status === 'delivered' ? (
                    <span className="text-stone-600">Delivered — awaiting community confirmation</span>
                  ) : (
                    <span className="text-stone-600">Not yet delivered</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
