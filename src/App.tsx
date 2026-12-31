import { BrowserRouter, HashRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { useEffect, useRef } from 'react';

// The downloadable single-file preview runs from file://, where the
// browser history API is unavailable — it uses hash routing instead.
const Router = import.meta.env.VITE_USE_HASH_ROUTER === '1' ? HashRouter : BrowserRouter;
import type { ReactNode } from 'react';
import Navbar from './components/Navbar';
import { AuthProvider, useAuth } from './lib/auth';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import ResetPassword from './pages/ResetPassword';
import Dashboard from './pages/Dashboard';
import AreaDetail from './pages/AreaDetail';
import PostNeed from './pages/PostNeed';
import Profile from './pages/Profile';
import Admin from './pages/Admin';
import Volunteers from './pages/Volunteers';
import VolunteerSignup from './pages/VolunteerSignup';
import Impact from './pages/Impact';
import PartnerProfile from './pages/PartnerProfile';
import FairSharePlanner from './pages/FairSharePlanner';

function RequireAuth({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  // BUG 14: remember where the user was headed, so login can send them
  // back instead of dropping them on the dashboard.
  if (!profile) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (!profile) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  // BUG 14: wrong-role bounces used to be silent — the Dashboard shows
  // the reason from location state (banner already added to Dashboard).
  if (profile.role !== 'admin') return <Navigate to="/dashboard" replace state={{ notice: 'You need an admin account to open that page.' }} />;
  return <>{children}</>;
}

// Posting a need is a Community-only job (Docs §2, full doc §3): NGOs and
// donors commit supplies instead, and Admin watches stats + closes/reopens
// needs. The server enforces the same rule (RLS "post own need").
function RequireCommunity({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (!profile) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (profile.role !== 'community') return <Navigate to="/dashboard" replace state={{ notice: 'Only community members can post a need.' }} />;
  return <>{children}</>;
}

// The auth pages are guest-only (BUG-V23): a signed-in user who opens
// /login or /register used to see the form under the logged-in navbar,
// and could accidentally start a new account/session flow. Send them to
// the dashboard instead, the same way the other guards redirect.
function RequireGuest({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (profile) {
    // BUG 14: send the user back where they were headed (the guards pass
    // state.from when they bounce a logged-out user to /login). This runs
    // in render as soon as the profile lands — no delayed navigate in
    // Login.handleSubmit, so the BUG-V35 late-navigate race cannot come
    // back: there is no stale callback that can fire after the user has
    // already moved on. Without a `from`, fall back to the dashboard and
    // say why (a signed-in user opening /login directly).
    const from = (location.state as { from?: string } | null)?.from;
    if (from) return <Navigate to={from} replace />;
    return <Navigate to="/dashboard" replace state={{ notice: 'You are already logged in.' }} />;
  }
  return <>{children}</>;
}

// Unknown routes get a real "Page not found" instead of a silent
// redirect home (tester report #5): the user should know the address
// they typed does not exist.
function NotFound() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-2xl font-bold text-stone-900">Page not found</h1>
      <p className="mt-2 text-sm text-stone-600">
        This page does not exist. You may have followed a broken link or typed the address wrong.
      </p>
      <div className="mt-4 flex gap-2">
        <Link
          to="/dashboard"
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Go to Dashboard
        </Link>
        <Link
          to="/"
          className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
        >
          Go to Home
        </Link>
      </div>
    </div>
  );
}

// Scroll restoration + legacy hash links, both inside the Router.
// 1. Scroll to top on every route change: each page is long, and without
//    this, opening /impact from the bottom of the Dashboard keeps the old
//    scroll position.
// 2. Legacy hash links (#/dashboard, #/areas/…) from the old HashRouter
//    build land on Home under BrowserRouter, which ignores the hash.
//    Redirect them once to the plain path instead of silently showing Home.
// 3. Recovery links (#access_token=…&type=recovery) can land on any page
//    when Supabase redirects to the Site URL instead of /reset-password.
//    Send them to /reset-password; the hash is already consumed by the
//    Supabase client at startup, so getSession() still finds the session.
function RouteEffects() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const hashRedirected = useRef(false);

  useEffect(() => {
    if (window.location.hash.includes('type=recovery') && pathname !== '/reset-password') {
      navigate('/reset-password', { replace: true });
    }
    if (!hashRedirected.current && window.location.hash.startsWith('#/')) {
      hashRedirected.current = true;
      navigate(window.location.hash.slice(1), { replace: true });
    }
  }, [navigate, pathname]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <RouteEffects />
        <div className="flex min-h-screen flex-col">
          <Navbar />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/impact" element={<Impact />} />
              <Route path="/partners/:org" element={<PartnerProfile />} />
              <Route
                path="/login"
                element={
                  <RequireGuest>
                    <Login />
                  </RequireGuest>
                }
              />
              <Route
                path="/register"
                element={
                  <RequireGuest>
                    <Register />
                  </RequireGuest>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <RequireGuest>
                    <ResetPassword />
                  </RequireGuest>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <RequireAuth>
                    <Dashboard />
                  </RequireAuth>
                }
              />
              <Route
                path="/areas/:id"
                element={
                  <RequireAuth>
                    <AreaDetail />
                  </RequireAuth>
                }
              />
              <Route
                path="/needs/new"
                element={
                  <RequireCommunity>
                    <PostNeed />
                  </RequireCommunity>
                }
              />
              <Route
                path="/profile"
                element={
                  <RequireAuth>
                    <Profile />
                  </RequireAuth>
                }
              />
              <Route
                path="/profile/:id"
                element={
                  <RequireAuth>
                    <Profile />
                  </RequireAuth>
                }
              />
              <Route
                path="/admin"
                element={
                  <RequireAdmin>
                    <Admin />
                  </RequireAdmin>
                }
              />
              <Route
                path="/volunteers"
                element={
                  <RequireAuth>
                    <Volunteers />
                  </RequireAuth>
                }
              />
              <Route
                path="/volunteers/signup"
                element={
                  <RequireAuth>
                    <VolunteerSignup />
                  </RequireAuth>
                }
              />
              <Route
                path="/fairshare"
                element={
                  <RequireAuth>
                    <FairSharePlanner />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
        </div>
      </Router>
    </AuthProvider>
  );
}
