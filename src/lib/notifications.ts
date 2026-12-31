import { fetchNeeds } from './data';
import type { Need, Offer, Profile } from './types';

// In-app notifications, derived from the data the app already fetches
// (needs + their offers). There is no notifications table, no RPC and
// no push/SMS/email — the bell shows the actionable states that exist
// RIGHT NOW in the live data, recomputed on every load. That is the
// honest limit of this MVP: an event appears when its underlying row
// reaches that state and disappears when the state moves on (e.g. a
// delivered offer that gets confirmed stops asking to be confirmed).
// Read/unread lives in localStorage per signed-in user, so it is
// per-browser only — a second device shows the same events unread.

export type NotificationKind =
  | 'offer-new'
  | 'offer-confirm'
  | 'need-covered'
  | 'offer-confirmed'
  | 'offer-disputed'
  | 'need-district'
  | 'dispute-review'
  | 'need-posted';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  // Plain-path link only — never a #/ hash link (BrowserRouter ignores
  // the hash and would land on Home).
  link: string;
  // Taken from the underlying row's created_at — never invented.
  createdAt: string;
}

// The dropdown stays readable: newest first, capped.
export const MAX_NOTIFICATIONS = 20;

function areaPath(need: Need): string {
  return `/areas/${need.area_id}`;
}

function districtOf(need: Need): string {
  return need.area?.district ?? 'this district';
}

function truncate(text: string, max = 80): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function offerNew(need: Need, offer: Offer): AppNotification {
  return {
    id: `offer-new:${offer.id}`,
    kind: 'offer-new',
    title: `New offer on ${need.item}`,
    body: `${offer.org_name} offered ${offer.quantity.toLocaleString()} ${need.unit}.`,
    link: areaPath(need),
    createdAt: offer.created_at,
  };
}

function offerConfirm(need: Need, offer: Offer): AppNotification {
  return {
    id: `offer-confirm:${offer.id}`,
    kind: 'offer-confirm',
    title: `Please confirm: ${need.item}`,
    body: `${offer.org_name} delivered ${offer.quantity.toLocaleString()} ${need.unit} — confirm receipt or report a problem.`,
    link: areaPath(need),
    createdAt: offer.created_at,
  };
}

function needCovered(need: Need): AppNotification {
  return {
    id: `need-covered:${need.id}`,
    kind: 'need-covered',
    title: `${need.item} is fully covered`,
    body: `Committed offers now cover all ${need.quantity.toLocaleString()} ${need.unit}.`,
    link: areaPath(need),
    createdAt: need.created_at,
  };
}

// Derive one signed-in user's events from the loaded needs (each with
// its offers + area attached, as fetchNeeds returns them).
export function deriveNotifications(profile: Profile, needs: Need[]): AppNotification[] {
  const out: AppNotification[] = [];

  for (const need of needs) {
    const offers = need.offers ?? [];

    // Community poster: what happened to the needs I posted.
    if (profile.role === 'community' && need.posted_by === profile.id) {
      for (const offer of offers) {
        out.push(offerNew(need, offer));
        // A delivered offer that is neither confirmed nor disputed is
        // still waiting on the poster — that is the one action here.
        if (offer.status === 'delivered' && !offer.confirmed && !offer.dispute_reason) {
          out.push(offerConfirm(need, offer));
        }
      }
      // Fully covered = committed or in transit. A delivered need is
      // not listed here — it already asks to be confirmed above instead.
      if (need.status === 'committed' || need.status === 'in_transit') {
        out.push(needCovered(need));
      }
    }

    // NGO / donor: what happened to the offers I made, plus new open
    // needs in my own district (needs carry created_at, so this event
    // type is supported).
    if (profile.role === 'ngo' || profile.role === 'donor') {
      for (const offer of offers) {
        if (offer.offered_by !== profile.id) continue;
        if (offer.confirmed) {
          out.push({
            id: `offer-confirmed:${offer.id}`,
            kind: 'offer-confirmed',
            title: 'Your delivery was confirmed',
            body: `${offer.quantity.toLocaleString()} ${need.unit} of ${need.item} confirmed received.`,
            link: areaPath(need),
            createdAt: offer.created_at,
          });
        }
        if (offer.dispute_reason) {
          out.push({
            id: `offer-disputed:${offer.id}`,
            kind: 'offer-disputed',
            title: 'Your delivery was disputed',
            body: `${need.item}: ${truncate(offer.dispute_reason)}`,
            link: areaPath(need),
            createdAt: offer.created_at,
          });
        }
      }
      if (
        need.status === 'open' &&
        profile.district &&
        need.area?.district === profile.district
      ) {
        out.push({
          id: `need-district:${need.id}`,
          kind: 'need-district',
          title: `New need in ${need.area.district}`,
          body: `${need.item} — ${need.quantity.toLocaleString()} ${need.unit} still needed.`,
          link: areaPath(need),
          createdAt: need.created_at,
        });
      }
    }

    // Admin: disputes to review, and every need that was posted.
    if (profile.role === 'admin') {
      for (const offer of offers) {
        if (offer.dispute_reason) {
          out.push({
            id: `dispute-review:${offer.id}`,
            kind: 'dispute-review',
            title: 'Dispute needs review',
            body: `${offer.org_name} — ${need.item}: ${truncate(offer.dispute_reason)}`,
            link: '/admin',
            createdAt: offer.created_at,
          });
        }
      }
      out.push({
        id: `need-posted:${need.id}`,
        kind: 'need-posted',
        title: 'New need posted',
        body: `${need.item} — ${need.quantity.toLocaleString()} ${need.unit} in ${districtOf(need)}.`,
        link: areaPath(need),
        createdAt: need.created_at,
      });
    }
  }

  // Newest first; the id tie-break keeps the order stable when two
  // events share a timestamp (e.g. one offer that is both new and
  // delivered).
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return out.slice(0, MAX_NOTIFICATIONS);
}

export async function fetchNotifications(profile: Profile): Promise<AppNotification[]> {
  const needs = await fetchNeeds();
  return deriveNotifications(profile, needs);
}

// --- Read state (localStorage, per user) ---------------------------------

function readKey(profileId: string): string {
  return `rl_notif_read_${profileId}`;
}

export function getReadIds(profileId: string): Set<string> {
  try {
    const raw = localStorage.getItem(readKey(profileId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function saveReadIds(profileId: string, ids: Set<string>): void {
  try {
    localStorage.setItem(readKey(profileId), JSON.stringify([...ids]));
  } catch {
    // Storage unavailable — the badge just shows unread again.
  }
}

export function markNotificationRead(profileId: string, id: string): void {
  const ids = getReadIds(profileId);
  ids.add(id);
  saveReadIds(profileId, ids);
}

export function markAllNotificationsRead(profileId: string, ids: string[]): void {
  const read = getReadIds(profileId);
  for (const id of ids) read.add(id);
  saveReadIds(profileId, read);
}

// "30 Dec, 13:00" — from the row's own created_at, nothing invented.
export function formatNotifTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
