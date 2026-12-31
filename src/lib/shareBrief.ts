import { remainingQty } from './priority';
import { CATEGORY_LABELS } from './types';
import type { Need } from './types';

// The public site. Plain paths only — never a #/ hash link: the app
// runs on BrowserRouter in production, so every hash link lands on Home.
export const SITE_URL = 'https://relieflink-orcin.vercel.app';

// Stable plain-path link to the need: its area page when the need has
// one, the dashboard otherwise.
export function needLink(need: Need): string {
  if (need.area) return `${SITE_URL}/areas/${need.area.id}`;
  return `${SITE_URL}/dashboard`;
}

// Short share text for WhatsApp — title, place, what is still needed
// (real numbers, never hardcoded), a plain-path link, and the source.
// Stays well under ~400 characters for the longest seed needs.
export function buildShareText(need: Need): string {
  const place = need.area ? `${need.area.district} — ${need.area.upazila}` : 'Bangladesh';
  const still = remainingQty(need);
  const needLine =
    still > 0
      ? `${still.toLocaleString()} ${need.unit} still needed (${CATEGORY_LABELS[need.category]})`
      : `Fully covered — thank you to everyone who helped (${CATEGORY_LABELS[need.category]})`;
  return [
    `Relief needed: ${need.item} in ${place}`,
    needLine,
    `Help: ${needLink(need)}`,
    'via ReliefLink',
  ].join('\n');
}

// wa.me share link for the same text.
export function buildShareUrl(need: Need): string {
  return `https://wa.me/?text=${encodeURIComponent(buildShareText(need))}`;
}
