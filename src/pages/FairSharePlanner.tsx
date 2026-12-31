import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { DISTRICTS } from '../lib/districts';
import { commitOffer, fetchAreas, fetchNeeds } from '../lib/data';
import { areaCoverage, remainingQty } from '../lib/priority';
import { buildPlan } from '../lib/allocation';
import type { FairSharePlan, PlanRow, StockInput } from '../lib/allocation';
import { areaLabel, CATEGORY_LABELS } from '../lib/types';
import type { Area, Need, NeedCategory } from '../lib/types';

// FairShare Allocation Planner (/fairshare): an NGO states its stock and
// the engine builds a fair allocation plan across open needs — highest
// FairShare score first, never more than a need still needs. One click
// commits the whole plan through the existing commitOffer (same rules as
// a manual commit: NGO/donor only, contact number required, no
// over-commit). Rule-based, no AI API. The from-district is where the
// relief travels from — it is shown on the plan and in the offer notes,
// but it does not change the score (the score is need-side only).
export default function FairSharePlanner() {
  const { profile, loading: authLoading } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<NeedCategory>('food');
  const [quantity, setQuantity] = useState('1000');
  const [unit, setUnit] = useState('packets');
  const [fromDistrict, setFromDistrict] = useState<string | null>(null);
  const [plan, setPlan] = useState<FairSharePlan | null>(null);
  const [planStock, setPlanStock] = useState<StockInput | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [committing, setCommitting] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [committingRow, setCommittingRow] = useState<string | null>(null);
  const [rowStatus, setRowStatus] = useState<Record<string, { state: 'done' | 'failed'; message?: string }>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [loadedAreas, loadedNeeds] = await Promise.all([fetchAreas(), fetchNeeds()]);
        if (!alive) return;
        setAreas(loadedAreas);
        setNeeds(loadedNeeds);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load needs.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // The travelling-from district defaults to the NGO's own district;
  // derived during render, not synced in an effect.
  const effectiveDistrict =
    fromDistrict ?? (profile?.district && DISTRICTS.includes(profile.district) ? profile.district : 'Dhaka');

  const coverageByAreaId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of areas) map[a.id] = areaCoverage(a.id, needs).pct / 100;
    return map;
  }, [areas, needs]);

  // Units the stock can be counted in: only the units open needs in the
  // chosen category actually use. A free-text unit let "1,000 packets"
  // of stock allocate 300 kg of cooking oil as if it were 300 packets.
  // The plan only ever covers needs measured in the chosen unit.
  const availableUnits = useMemo(() => {
    const units = [
      ...new Set(
        needs
          .filter((n) => n.category === category && n.status === 'open' && remainingQty(n) > 0)
          .map((n) => n.unit),
      ),
    ];
    return units.length ? units : ['packets'];
  }, [needs, category]);

  const handleCategoryChange = (c: NeedCategory) => {
    setCategory(c);
    const units = [
      ...new Set(
        needs
          .filter((n) => n.category === c && n.status === 'open' && remainingQty(n) > 0)
          .map((n) => n.unit),
      ),
    ];
    setUnit(units[0] ?? 'packets');
  };

  const canPlan = profile?.role === 'ngo' || profile?.role === 'donor';

  const handleBuild = () => {
    setFormError(null);
    setCommitted(false);
    setRowStatus({});
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setFormError('Enter a whole-number quantity greater than zero.');
      setPlan(null);
      return;
    }
    const stock: StockInput = { category, quantity: qty, unit: unit.trim() || 'packets', fromDistrict: effectiveDistrict };
    setPlanStock(stock);
    setPlan(buildPlan(stock, needs, areas, coverageByAreaId));
  };

  // Commit one plan row on its own, through the same commitOffer as a
  // manual commit (NGO/donor only, contact number required, no
  // over-commit). Rows already committed are skipped by Commit all.
  const handleCommitRow = async (row: PlanRow) => {
    if (!profile || !plan || committing || committed || committingRow) return;
    setCommittingRow(row.need.id);
    try {
      await commitOffer(
        {
          need_id: row.need.id,
          quantity: row.allocated,
          note: `FairShare plan from ${planStock?.fromDistrict ?? ''} — score ${row.score.toFixed(1)}`,
        },
        profile,
      );
      setRowStatus((prev) => ({ ...prev, [row.need.id]: { state: 'done' } }));
      // Reload so a later commit sees the fresh remaining quantities.
      try {
        setNeeds(await fetchNeeds());
      } catch {
        // The commit already landed; a stale list is a display issue only.
      }
    } catch (err) {
      setRowStatus((prev) => ({
        ...prev,
        [row.need.id]: { state: 'failed', message: err instanceof Error ? err.message : 'Commit failed.' },
      }));
    } finally {
      setCommittingRow(null);
    }
  };

  const handleCommitAll = async () => {
    if (!plan || !profile || committing || committed) return;
    setCommitting(true);
    const next: Record<string, { state: 'done' | 'failed'; message?: string }> = {};
    for (const row of plan.rows) {
      // A row committed on its own is not committed twice.
      if (rowStatus[row.need.id]?.state === 'done') {
        next[row.need.id] = { state: 'done' };
        continue;
      }
      try {
        await commitOffer(
          {
            need_id: row.need.id,
            quantity: row.allocated,
            note: `FairShare plan from ${planStock?.fromDistrict ?? ''} — score ${row.score.toFixed(1)}`,
          },
          profile,
        );
        next[row.need.id] = { state: 'done' };
      } catch (err) {
        next[row.need.id] = { state: 'failed', message: err instanceof Error ? err.message : 'Commit failed.' };
      }
      setRowStatus({ ...next });
    }
    setCommitting(false);
    const allDone = plan.rows.every((r) => next[r.need.id]?.state === 'done');
    if (allDone) {
      setCommitted(true);
      // Reload so the board (and a rebuilt plan) sees the new offers.
      try {
        setNeeds(await fetchNeeds());
      } catch {
        // The commits already landed; a stale list is a display issue only.
      }
    }
  };

  if (authLoading || loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-500">Loading…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-900">FairShare Allocation Planner</h1>
      <p className="mt-1 text-sm text-stone-600">
        Tell the engine what stock you have. It builds a fair plan — highest FairShare score first,
        never more than a need still needs — and commits the whole plan in one click. Every score is
        explained: severity + urgency + families + still-needed share + days unmet + uncovered-area bonus.
      </p>

      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {!canPlan && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Only NGOs and donors can build an allocation plan. Community members post needs; admins watch the board.
        </p>
      )}

      <div className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
        <h2 className="text-sm font-bold text-stone-900">Your stock</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Category</span>
            <select
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value as NeedCategory)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              {(Object.keys(CATEGORY_LABELS) as NeedCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Quantity</span>
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Unit</span>
            <select
              value={availableUnits.includes(unit) ? unit : availableUnits[0]}
              onChange={(e) => setUnit(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              {availableUnits.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Travelling from (district)</span>
            <select
              value={effectiveDistrict}
              onChange={(e) => setFromDistrict(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </div>
        {formError && <p className="mt-3 text-sm text-red-600">{formError}</p>}
        <button
          type="button"
          onClick={handleBuild}
          disabled={!canPlan}
          className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          Build a fair plan
        </button>
      </div>

      {plan && planStock && (
        <div className="mt-6">
          {plan.rows.length === 0 ? (
            <p className="rounded-lg bg-stone-50 px-3 py-3 text-sm text-stone-600">
              No open {CATEGORY_LABELS[planStock.category].toLowerCase()} needs still need relief right now —
              every need in this category is already fully covered, delivered or closed. Try another category.
            </p>
          ) : (
            <>
              <div className="rounded-lg border border-stone-200 bg-white p-4">
                <h2 className="text-sm font-bold text-stone-900">
                  Plan: {plan.equity.totalAllocated.toLocaleString()} of{' '}
                  {planStock.quantity.toLocaleString()} {planStock.unit} from {planStock.fromDistrict}
                  {plan.equity.stockLeft > 0 &&
                    ` — ${plan.equity.stockLeft.toLocaleString()} ${planStock.unit} left unallocated (no more open ${CATEGORY_LABELS[planStock.category].toLowerCase()} needs)`}
                </h2>
                <p className="mt-1 text-sm text-stone-600">
                  Least-covered area: {plan.equity.leastBeforePct}% → {plan.equity.leastAfterPct}% (
                  {plan.equity.leastBeforeArea}
                  {plan.equity.leastBeforeArea !== plan.equity.leastAfterArea
                    ? ` → ${plan.equity.leastAfterArea}`
                    : ''}
                  ). Families reached: {plan.equity.familiesReached.toLocaleString()}
                  {plan.equity.familiesReachedDetail.length > 0 &&
                    ` — ${plan.equity.familiesReachedDetail
                      .map(
                        (d) =>
                          `${d.district} ${d.families.toLocaleString()} × ${d.pct}% = ${d.reached.toLocaleString()}`,
                      )
                      .join(' + ')}`}
                  .
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  Every quantity in this plan is in {planStock.unit} — the plan only covers
                  needs measured in {planStock.unit}; needs in other units are not part of
                  this plan. Families reached counts each area once, scaled by its coverage
                  after this plan. The travelling-from district is shown on the plan — it
                  does not change the score.
                </p>
              </div>

              <div className="mt-4 overflow-x-auto rounded-lg border border-stone-200 bg-white">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs text-stone-500">
                      <th className="px-4 py-3 font-semibold">Need</th>
                      <th className="px-4 py-3 font-semibold">Area</th>
                      <th className="px-4 py-3 font-semibold">Allocated</th>
                      <th className="px-4 py-3 font-semibold">Score</th>
                      <th className="px-4 py-3 font-semibold">Why this rank?</th>
                      <th className="px-4 py-3 font-semibold">Commit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.rows.map((row) => {
                      const st = rowStatus[row.need.id];
                      return (
                        <tr key={row.need.id} className="border-b border-stone-100 last:border-0">
                          <td className="px-4 py-3 font-semibold text-stone-900">{row.need.item}</td>
                          <td className="px-4 py-3 text-stone-700">
                            {row.area ? areaLabel(row.area) : 'Unknown area'}
                          </td>
                          <td className="px-4 py-3 text-stone-700">
                            {row.allocated.toLocaleString()} {row.need.unit}
                          </td>
                          <td className="px-4 py-3 font-semibold text-emerald-800">{row.score.toFixed(1)}</td>
                          <td className="px-4 py-3 text-xs text-stone-600">{row.reason}</td>
                          <td className="px-4 py-3 text-sm">
                            {st?.state === 'done' ? (
                              <span className="font-semibold text-emerald-700">Committed ✓</span>
                            ) : st?.state === 'failed' ? (
                              <span className="space-x-2">
                                <span className="text-red-700">Failed: {st.message}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCommitRow(row)}
                                  disabled={!canPlan || committing || committed || committingRow !== null}
                                  className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                >
                                  Retry
                                </button>
                              </span>
                            ) : committingRow === row.need.id ? (
                              <span className="text-stone-500">Committing…</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCommitRow(row)}
                                disabled={!canPlan || committing || committed || committingRow !== null}
                                className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                Commit
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 rounded-lg border border-stone-200 bg-white p-4">
                <h2 className="text-sm font-bold text-stone-900">Coverage before → after this plan</h2>
                <ul className="mt-3 space-y-3">
                  {plan.beforeAfter.map((b) => (
                    <li key={b.area.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <span className="font-semibold text-stone-800">{areaLabel(b.area)}</span>
                        <span className="text-stone-600">
                          {b.beforeMatched}/{b.total} matched ({b.beforePct}%) → {b.afterMatched}/{b.total} matched (
                          {b.afterPct}%)
                        </span>
                      </div>
                      <div className="mt-1 flex gap-2">
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                          <div className="h-full bg-stone-400" style={{ width: `${b.beforePct}%` }} />
                        </div>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                          <div className="h-full bg-emerald-600" style={{ width: `${b.afterPct}%` }} />
                        </div>
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500">Grey = before · green = after this plan</p>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={handleCommitAll}
                disabled={committing || committed || !canPlan}
                className="mt-4 w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {committed
                  ? 'Plan committed ✓'
                  : committing
                    ? 'Committing…'
                    : `Commit all ${plan.rows.length} offer${plan.rows.length === 1 ? '' : 's'}`}
              </button>
              {committed && (
                <p className="mt-2 text-sm text-emerald-700">
                  All offers committed. Build a new plan to see what is still needed.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
