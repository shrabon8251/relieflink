import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { commitOffer, confirmOffer, disputeOffer, fetchProfileById, updateOfferStatus } from '../lib/data';
import { remainingQty, suggestAlternative } from '../lib/priority';
import type { Need } from '../lib/types';
import { areaLabel, CATEGORY_LABELS, STATUS_LABELS } from '../lib/types';
import ShareButton from './ShareButton';

const URGENCY_STYLE: Record<string, string> = {
  urgent: 'bg-red-100 text-red-800',
  high: 'bg-orange-100 text-orange-800',
  normal: 'bg-stone-100 text-stone-700',
};

const STATUS_STYLE: Record<string, string> = {
  open: 'bg-emerald-100 text-emerald-800',
  committed: 'bg-sky-100 text-sky-800',
  in_transit: 'bg-amber-100 text-amber-800',
  delivered: 'bg-stone-200 text-stone-700',
  closed: 'bg-stone-100 text-stone-500',
};

export default function NeedCard({
  need,
  allNeeds,
  onChanged,
  hideAreaLink,
}: {
  need: Need;
  allNeeds?: Need[];
  onChanged: () => void;
  // #9b: AreaDetail passes this — its cards link to the page they are
  // already on, so the link is hidden there and kept everywhere else.
  hideAreaLink?: boolean;
}) {
  const { profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [showCommit, setShowCommit] = useState(false);
  // BUG 17: default to 1, not the full remaining amount — one click used
  // to commit everything. Reset on every open too (see openCommit), so a
  // previous quantity/note never carries over into the next commit.
  // The quantity is a STRING, not a number: Number(e.target.value)
  // silently rewrites what was typed — "-1" loses its minus (Number("-")
  // is NaN, so React re-renders the field empty and the next keystroke
  // becomes "1"), "1e3" becomes 1000, "-5" becomes 5. The friend's "-1"
  // commit created a real 1-unit offer. Strict rule: digits only
  // (^[0-9]+$), at least 1, at most what is still needed. Anything else
  // shows an inline error and blocks submit — typed text is never
  // rewritten.
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which offer the poster is reporting as not received, and the reason.
  const [disputingId, setDisputingId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const remaining = remainingQty(need);
  const committed = need.quantity - remaining;
  // Digits-only parse of the raw typed text: /^[0-9]+$/ rejects "-1",
  // "1e3", "2.5" and "abc" outright instead of Number() coercing them.
  const qtyDigits = /^[0-9]+$/.test(quantity);
  const parsedQty = qtyDigits ? parseInt(quantity, 10) : NaN;
  const overCommit = showCommit && qtyDigits && parsedQty > remaining;
  // A commitment is only valid for a whole number of units between 1 and
  // what is still needed. On a fully covered need the quantity defaults
  // to 0 (remainingQty), so without this the Confirm button stays enabled
  // on an invalid zero-quantity commitment.
  const quantityValid =
    qtyDigits && Number.isInteger(parsedQty) && parsedQty >= 1 && parsedQty <= remaining;
  const alternative =
    overCommit && allNeeds ? suggestAlternative(allNeeds, need.category, need.id) : null;

  // The button shows only while something is still needed. A need can
  // sit in the database with status 'committed' while still having
  // remaining quantity (e.g. the seed Blankets need: 500/2,000 committed,
  // 1,500 still needed) — the backend's own rule is "a need stays open
  // until it is fully covered", so the gate must follow the remaining
  // quantity, not the stored status. Only delivered/closed needs are
  // excluded, matching commit_offer's rejections (BUG 11).
  const canCommit =
    profile &&
    (profile.role === 'ngo' || profile.role === 'donor') &&
    need.status !== 'delivered' &&
    need.status !== 'closed' &&
    remaining > 0;

  // All of my offers on this need, not just the first one: a user can commit
  // twice to the same need, and each offer advances on its own.
  const myOffers = profile
    ? (need.offers ?? []).filter((o) => o.offered_by === profile.id)
    : [];

  const isPoster = profile && profile.id === need.posted_by;

  // Delivery confirmation is per-OFFER now (migrate-v05): the poster
  // confirms or disputes each delivered offer separately, and the need
  // shows "Verified delivery" only once EVERY offer is confirmed. The
  // old need-level "Confirm received" button is gone — there is exactly
  // one confirmation path.
  // The "please confirm…" prompt follows the same condition as the
  // buttons: it shows only to the poster, and only while at least one
  // delivered offer is still unconfirmed and undisputed. Anyone else
  // sees no prompt (there is nothing they can do on this card), and
  // once every offer is resolved the prompt goes away instead of
  // lingering on a delivered need.
  const actionableDeliveredOffers = isPoster
    ? (need.offers ?? []).filter(
        (o) => o.status === 'delivered' && !o.confirmed && !o.dispute_reason,
      )
    : [];

  // A need that was delivered + verified and later closed by an admin
  // keeps its delivery outcome visible: the primary pill stays
  // "Delivered" and the closure is a separate marker, so the delivery
  // state is never silently replaced by "Closed". A closed need that
  // was never delivered keeps the plain "Closed" pill.
  const closedVerified = need.status === 'closed' && need.verified;
  const displayStatus = closedVerified ? 'delivered' : need.status;

  // A contact number is required before committing relief: without it
  // the community has no way to reach the NGO / donor. Send the user
  // to /profile instead of creating the offer — data.ts throws the same
  // way as a backstop.
  const phoneGate = () => {
    if (!profile) return true;
    if (!profile.phone || !profile.phone.trim()) {
      navigate('/profile', {
        state: { notice: 'Contact number add koro — tarpor donation request/commit korte parba' },
      });
      return true;
    }
    return false;
  };

  const openCommit = () => {
    if (phoneGate()) return;
    // BUG 17: reset the form on every open (a previous quantity/note
    // used to carry over), and tell other cards to close theirs — only
    // one commit form is open at a time.
    setQuantity('1');
    setNote('');
    setError(null);
    window.dispatchEvent(new CustomEvent('relieflink:commit-open', { detail: need.id }));
    setShowCommit(true);
  };

  // BUG 17: single-open — when another card's form opens, close this
  // one. Esc closes the form too. Both are window listeners scoped to
  // this card's need id, so no parent state or prop changes are needed
  // (Dashboard/AreaDetail call sites untouched).
  useEffect(() => {
    const closeOthers = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== need.id) setShowCommit(false);
    };
    window.addEventListener('relieflink:commit-open', closeOthers);
    return () => window.removeEventListener('relieflink:commit-open', closeOthers);
  }, [need.id]);

  useEffect(() => {
    if (!showCommit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCommit(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCommit]);

  const handleCommit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    // BUG 28: the gate must read the profile as it is NOW, not as it
    // was at login. openCommit already gated on the login-time profile,
    // but a phone removed in another tab after the form opened would
    // still submit — re-fetch fresh here and block with the same gate
    // notice + redirect. commitOffer re-checks again as a backstop.
    const fresh = await fetchProfileById(profile.id);
    const current = fresh ?? profile;
    if (!current.phone || !current.phone.trim()) {
      // Sync the signed-in profile first: /profile only shows the
      // gate notice (and seeds an empty phone field) when the profile
      // it reads lacks a number — without this the stale in-memory
      // copy would hide the notice and still show the old number.
      await refreshProfile();
      navigate('/profile', {
        state: { notice: 'Contact number add koro — tarpor donation request/commit korte parba' },
      });
      return;
    }
    if (!quantityValid) {
      setError('Enter a quantity between 1 and what is still needed.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await commitOffer({ need_id: need.id, quantity: parsedQty, note }, current);
      setShowCommit(false);
      // BUG 25: reset the form after a successful commit too, so the
      // next open never shows the old quantity/note (openCommit also
      // resets, so the two paths are coherent).
      setQuantity('1');
      setNote('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not commit the offer.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async (offerId: string, status: 'in_transit' | 'delivered') => {
    setBusy(true);
    try {
      await updateOfferStatus(offerId, status);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOffer = async (offerId: string) => {
    setBusy(true);
    setError(null);
    try {
      if (!profile) return;
      await confirmOffer(offerId, profile);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm the delivery.');
    } finally {
      setBusy(false);
    }
  };

  const handleDispute = async (offerId: string) => {
    if (!disputeReason.trim()) {
      setError('Please say what was not received.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!profile) return;
      await disputeOffer(offerId, disputeReason, profile);
      setDisputingId(null);
      setDisputeReason('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not report the missing delivery.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
            {CATEGORY_LABELS[need.category]}
          </p>
          {/* BUG-16-01: a single unbreakable long word in a title used to
              force the whole card grid 42px wider than the viewport on
              phones (the grid track takes the card's min-content width).
              min-w-0 on the card + break-words on the title keeps it in. */}
          <h3 className="mt-0.5 break-words text-lg font-bold text-stone-900">{need.item}</h3>
          <p className="text-sm text-stone-600">
            {need.area ? areaLabel(need.area) : 'Area unknown'} ·{' '}
            {need.quantity.toLocaleString()} {need.unit}
          </p>
          {need.poster_name && (
            <p className="text-sm text-stone-600">
              Posted by{' '}
              <Link
                to={`/profile/${need.posted_by}`}
                className="font-medium text-emerald-700 hover:underline"
              >
                {need.poster_name}
              </Link>
            </p>
          )}
          {need.is_predicted && need.predicted_basis && (
            <p className="mt-1 break-words text-xs text-amber-800">
              Forecast basis: {need.predicted_basis}
            </p>
          )}
          {(committed > 0 || need.status === 'open') && (
            <p className="mt-1 text-sm font-medium text-stone-700">
              {committed > 0 ? (
                <>
                  {committed.toLocaleString()} of {need.quantity.toLocaleString()} committed ·{' '}
                  <span className={remaining === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                    {remaining === 0
                      ? 'fully covered'
                      : `${remaining.toLocaleString()} still needed`}
                  </span>
                </>
              ) : (
                <span className="text-amber-700">
                  {remaining.toLocaleString()} still needed
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${URGENCY_STYLE[need.urgency]}`}>
            {need.urgency}
          </span>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[displayStatus]}`}>
            {STATUS_LABELS[displayStatus]}
          </span>
          {/* FairShare Anticipatory Mode (migrate-v10): an honest amber
              badge — this need was created before a disaster arrived, from
              a stated basis, and is not a confirmed need yet. */}
          {need.is_predicted && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
              Forecast — not yet confirmed
            </span>
          )}
          {closedVerified && (
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE.closed}`}>
              Closed
            </span>
          )}
          {need.verified && (
            <span className="rounded-full bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white">
              ✓ Verified delivery
            </span>
          )}
        </div>
      </div>

      {(need.offers ?? []).length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-stone-100 pt-3">
          {(need.offers ?? []).map((offer) => {
            // The advance button lives on the offer's own row: a status
            // button used to sit in a separate row below the whole list,
            // so it looked like it belonged to the offer printed above it
            // — e.g. a donor's own button next to another group's line.
            const isMine = profile != null && offer.offered_by === profile.id;
            // Per-offer confirmation (migrate-v05): only the poster sees
            // these, and only on a delivered offer that is neither
            // confirmed nor disputed.
            const canConfirmOffer =
              isPoster &&
              offer.status === 'delivered' &&
              !offer.confirmed &&
              !offer.dispute_reason;
            return (
              <div key={offer.id} className="flex flex-wrap items-center justify-between gap-2">
                {/* BUG-16-01: same word-break guard for offer notes. */}
                <p className="min-w-0 break-words text-sm text-stone-600">
                  <Link
                    to={`/profile/${offer.offered_by}`}
                    className="font-semibold text-stone-800 hover:text-emerald-700 hover:underline"
                  >
                    {offer.org_name}
                  </Link>{' '}
                  committed {offer.quantity.toLocaleString()} ·{' '}
                  <span className="capitalize">{offer.status.replace('_', ' ')}</span>
                  {offer.note ? ` — ${offer.note}` : ''}
                  {isMine && (
                    <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                      Your offer
                    </span>
                  )}
                  {offer.confirmed && (
                    <span className="ml-1.5 rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">
                      ✓ Received
                    </span>
                  )}
                  {offer.dispute_reason && (
                    <span className="ml-1.5 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                      Disputed: {offer.dispute_reason}
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  {isMine && offer.status === 'committed' && (
                    <button
                      onClick={() => handleAdvance(offer.id, 'in_transit')}
                      disabled={busy}
                      className="rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Mark in transit
                      {myOffers.length > 1 ? ` (${offer.quantity.toLocaleString()} ${need.unit})` : ''}
                    </button>
                  )}
                  {isMine && offer.status === 'in_transit' && (
                    <button
                      onClick={() => handleAdvance(offer.id, 'delivered')}
                      disabled={busy}
                      className="rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Mark delivered
                      {myOffers.length > 1 ? ` (${offer.quantity.toLocaleString()} ${need.unit})` : ''}
                    </button>
                  )}
                  {canConfirmOffer && (
                    <>
                      <button
                        onClick={() => handleConfirmOffer(offer.id)}
                        disabled={busy}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        Confirm received
                      </button>
                      <button
                        onClick={() => {
                          setDisputingId(offer.id);
                          setDisputeReason('');
                          setError(null);
                        }}
                        disabled={busy}
                        className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        Did not receive? Report
                      </button>
                    </>
                  )}
                </div>
                {disputingId === offer.id && (
                  <div className="mt-2 w-full rounded-lg bg-red-50 p-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-red-800">
                        What did not arrive?
                      </span>
                      <input
                        type="text"
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                        placeholder="e.g. The 40 blankets never arrived"
                        className="mt-1 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => handleDispute(offer.id)}
                        disabled={busy}
                        className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        Report missing delivery
                      </button>
                      <button
                        onClick={() => {
                          setDisputingId(null);
                          setDisputeReason('');
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {actionableDeliveredOffers.length > 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Delivered by the NGOs — please confirm or report each delivered offer below.
        </p>
      )}

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {canCommit && !showCommit && (
          <button
            onClick={openCommit}
            className="rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Commit an offer
          </button>
        )}
        {need.area && !hideAreaLink && (
          <Link
            to={`/areas/${need.area.id}`}
            className="rounded-lg border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Area details
          </Link>
        )}
        <ShareButton need={need} />
      </div>

      {showCommit && (
        <form onSubmit={handleCommit} className="mt-3 space-y-3 rounded-lg bg-stone-50 p-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">
                Quantity (still needed: {remaining.toLocaleString()})
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                required
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">Unit</span>
              <input type="text" value={need.unit} disabled className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-100 px-3 py-2 text-sm text-stone-500" />
            </label>
          </div>
          {overCommit && (
            <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
              This need only needs {remaining.toLocaleString()} more — {parsedQty.toLocaleString()}{' '}
              would be more than required.
              {alternative && alternative.area ? (
                <>
                  {' '}Consider helping {alternative.area.district} instead: {alternative.item} (
                  {remainingQty(alternative).toLocaleString()} {alternative.unit} still needed).
                </>
              ) : (
                <> Consider a smaller quantity, or pick another open need.</>
              )}
            </p>
          )}
          {/* BUG 17: an invalid quantity used to disable Confirm with no
              explanation (the message only appeared after submit, which
              never runs while the button is disabled). Say why, live. */}
          {remaining > 0 && !quantityValid && (
            <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
              {!qtyDigits && quantity !== ''
                ? 'Enter a whole number using digits only — no minus sign, decimals or letters.'
                : 'Enter a quantity between 1 and what is still needed.'}
            </p>
          )}
          {remaining === 0 && (
            <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700">
              This need is already fully covered — there is nothing left to commit.
            </p>
          )}
          <label className="block">
            <span className="text-xs font-semibold text-stone-600">Note (optional)</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Departing Dhaka tomorrow morning"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !quantityValid}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? 'Committing…' : 'Confirm commitment'}
            </button>
            <button
              type="button"
              onClick={() => setShowCommit(false)}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
