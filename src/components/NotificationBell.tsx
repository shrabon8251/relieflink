import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import {
  fetchNotifications,
  formatNotifTime,
  getReadIds,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from '../lib/notifications';

// Bell in the navbar: an unread-count badge + a dropdown of the events
// derived from the live data (see src/lib/notifications.ts). Logged-out
// users never see it — the Navbar only renders it inside the signed-in
// branch. Read state is localStorage per user, so the badge is honest
// about THIS browser only.
export default function NotificationBell() {
  const { profile } = useAuth();
  const [events, setEvents] = useState<AppNotification[] | null>(null);
  // Read ids are derived during render from localStorage (bumped by
  // readVersion after every mark-read), not set inside an effect.
  const [readVersion, setReadVersion] = useState(0);
  const readIds = useMemo(
    () => (profile ? getReadIds(profile.id) : new Set<string>()),
    [profile, readVersion],
  );
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    try {
      const list = await fetchNotifications(profile);
      setEvents(list);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    void load();
    // The board refreshes every 30s; the bell follows the same rhythm
    // so a new offer shows up without a reload.
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, [profile, load]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open ]);

  if (!profile) return null;

  const unread = events?.filter((e) => !readIds.has(e.id)) ?? [];

  const handleMarkAllRead = () => {
    if (!events) return;
    markAllNotificationsRead(
      profile.id,
      events.map((e) => e.id),
    );
    setReadVersion((v) => v + 1);
  };

  const handleOpenEvent = (id: string) => {
    markNotificationRead(profile.id, id);
    setReadVersion((v) => v + 1);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread.length > 0 ? `${unread.length} unread notifications` : 'Notifications'}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-100"
      >
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Click-outside layer. */}
          <button
            type="button"
            aria-label="Close notifications"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2.5">
              <span className="text-sm font-semibold text-stone-900">Notifications</span>
              {unread.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                >
                  Mark all read
                </button>
              )}
            </div>
            {failed ? (
              <p className="px-4 py-6 text-sm text-stone-500">
                Could not load notifications. Try reopening this menu.
              </p>
            ) : events === null ? (
              <p className="px-4 py-6 text-sm text-stone-500">Loading…</p>
            ) : events.length === 0 ? (
              <p className="px-4 py-6 text-sm text-stone-500">
                No notifications yet. New offers, deliveries and disputes will show up here.
              </p>
            ) : (
              <ul className="max-h-96 overflow-y-auto">
                {events.map((e) => {
                  const isUnread = !readIds.has(e.id);
                  return (
                    <li key={e.id} className="border-b border-stone-100 last:border-b-0">
                      <Link
                        to={e.link}
                        onClick={() => handleOpenEvent(e.id)}
                        className={`block px-4 py-3 hover:bg-stone-50 ${isUnread ? 'bg-emerald-50/60' : ''}`}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-stone-900">{e.title}</span>
                          <span className="shrink-0 text-xs text-stone-400">{formatNotifTime(e.createdAt)}</span>
                        </span>
                        <span className="mt-0.5 block text-sm text-stone-600">{e.body}</span>
                        {isUnread && (
                          <span className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            New
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
