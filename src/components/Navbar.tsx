import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import NotificationBell from './NotificationBell';
import { isSupabaseConfigured } from '../lib/supabase';

export default function Navbar() {
  const { profile, loading, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link to="/" className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-lg font-bold text-white">
            R
          </span>
          <span className="text-xl font-bold tracking-tight text-stone-900">
            Relief<span className="text-emerald-700">Link</span>
          </span>
        </Link>

        <nav className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-stone-600 sm:gap-x-5">
          <Link to="/" className="hover:text-emerald-700">Home</Link>
          <Link to="/impact" className="hover:text-emerald-700">Impact</Link>
          <Link to="/dashboard" className="hover:text-emerald-700">Dashboard</Link>
          <Link to="/volunteers" className="hover:text-emerald-700">Volunteers</Link>
          <Link to="/fairshare" className="hover:text-emerald-700">FairShare</Link>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {!isSupabaseConfigured && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
              Demo data
            </span>
          )}
          {/* While auth is still loading the profile is null, which used
              to flash the logged-out Log in / Register buttons on every
              refresh (tester report #10). Show a neutral placeholder
              until the profile resolves instead. */}
          {loading ? (
            <span className="text-sm text-stone-400">Loading…</span>
          ) : profile ? (
            <>
              <span className="hidden text-sm text-stone-600 sm:block">
                {profile.name}
                <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold capitalize text-emerald-800">
                  {profile.role}
                </span>
              </span>
              <NotificationBell />
              <Link
                to="/profile"
                className="text-sm font-medium text-stone-600 hover:text-emerald-700"
              >
                Profile
              </Link>
              {profile.role === 'admin' && (
                <Link
                  to="/admin"
                  className="rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700"
                >
                  Admin
                </Link>
              )}
              <button
                onClick={handleSignOut}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Log in
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
              >
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
