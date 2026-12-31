import { useState } from 'react';
import { buildShareText, buildShareUrl } from '../lib/shareBrief';
import type { Need } from '../lib/types';

// One-click WhatsApp share for a need card. Opens the wa.me link in a
// new tab; when the popup is blocked (window.open returns null) it falls
// back to copying the exact same brief text to the clipboard and says so.
// Sends no extra data anywhere — the text is built locally from the need.
export default function ShareButton({ need }: { need: Need }) {
  const [copied, setCopied] = useState(false);

  async function copyFallback() {
    const text = buildShareText(need);
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Clipboard API unavailable (e.g. non-secure context) — legacy
      // textarea fallback.
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  }

  function handleShare() {
    const win = window.open(buildShareUrl(need), '_blank', 'noopener,noreferrer');
    if (!win) {
      void copyFallback();
    }
  }

  return (
    <button
      type="button"
      onClick={handleShare}
      className="rounded-lg border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
      title="Share this need on WhatsApp"
    >
      {copied ? 'Copied' : 'Share'}
    </button>
  );
}
