import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';

// The downloadable single-file preview runs from file://, where the
// browser history API is unavailable — it uses hash routing instead.
const Router = import.meta.env.VITE_USE_HASH_ROUTER === '1' ? HashRouter : BrowserRouter;
import type { ReactNode } from 'react';
import Navbar from './components/Navbar';
import { AuthProvider, useAuth } from './lib/auth';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import AreaDetail from './pages/AreaDetail';
import PostNeed from './pages/PostNeed';
import Profile from './pages/Profile';
import Admin from './pages/Admin';
import Docs from './pages/Docs';

function RequireAuth({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (!profile) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

// Posting a need is a Community-only job (Docs §2, full doc §3): NGOs and
// donors commit supplies instead, and Admin watches stats + closes/reopens
// needs. The server enforces the same rule (RLS "post own need").
function RequireCommunity({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.role !== 'community') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

// The auth pages are guest-only (BUG-V23): a signed-in user who opens
// /login or /register used to see the form under the logged-in navbar,
// and could accidentally start a new account/session flow. Send them to
// the dashboard instead, the same way the other guards redirect.
function RequireGuest({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) {
    return <p className="mx-auto max-w-6xl px-4 py-12 text-sm text-stone-500">Loading…</p>;
  }
  if (profile) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="flex min-h-screen flex-col">
          <Navbar />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<Landing />} />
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
              <Route path="/docs" element={<Docs />} />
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
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </Router>
    </AuthProvider>
  );
}
