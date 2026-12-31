import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import DemoCredentials from '../components/DemoCredentials';
import { useAuth } from '../lib/auth';

// BUG 32: app-level login rate limit. After 5 failed attempts the
// button locks for a growing delay (30s, then 60s, then 90s, ...),
// so a password-guessing loop cannot run unchecked. The counter
// resets on a successful login. This is app-level only — a page
// reload resets the counter, and the server (Supabase Auth) is the
// real backstop; the delay here slows a casual guessing loop in the
// UI. Demo-mode sign-in returns instantly, so the lock is what makes
// rapid retries expensive.
const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCK_SECONDS = 30;

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // BUG 26: show-password toggle only (the toggle itself). The full
  // forgot-password flow lives on /reset-password.
  const [showPassword, setShowPassword] = useState(false);
  // A notice carried in from the password reset (or another page).
  const location = useLocation();
  const resetNotice = (location.state as { notice?: string } | null)?.notice ?? null;
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockouts, setLockouts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockLeft, setLockLeft] = useState(0);

  // Derived from the countdown state (not Date.now() in render — the
  // interval updates lockLeft and clears lockedUntil together, so the
  // two always agree).
  const locked = lockedUntil != null && lockLeft > 0;

  // Tick the countdown while locked; the interval re-render is what
  // re-enables the button when the delay expires.
  useEffect(() => {
    if (lockedUntil == null) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setLockLeft(left);
      if (left <= 0) setLockedUntil(null);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (locked) {
      setError(`Too many failed attempts. Try again in ${lockLeft} seconds.`);
      return;
    }
    setBusy(true);
    setError(null);
    const err = await signIn(email.trim(), password);
    setBusy(false);
    if (err) {
      const next = failedAttempts + 1;
      if (next >= MAX_FAILED_ATTEMPTS) {
        // Lockout, with a growing delay each time it trips.
        const seconds = BASE_LOCK_SECONDS * (lockouts + 1);
        setLockouts((n) => n + 1);
        setFailedAttempts(0);
        setLockedUntil(Date.now() + seconds * 1000);
        setLockLeft(seconds);
        setError(`Too many failed attempts. Try again in ${seconds} seconds.`);
      } else {
        setFailedAttempts(next);
        setError(err);
      }
      return;
    }
    // Success resets the counter and any lockout.
    setFailedAttempts(0);
    setLockouts(0);
    setLockedUntil(null);
    // No navigate here on purpose (BUG-V35): signIn sets the profile
    // before it returns, and RequireGuest already redirects a signed-in
    // user to /dashboard as soon as the profile lands. signIn awaits its
    // own profiles fetch, which can resolve ~1s AFTER the auth listener's
    // identical fetch — so a navigate here would fire late and yank the
    // user back to /dashboard from wherever they already went (e.g. /admin).
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-bold text-stone-900">Log in</h1>
      <p className="mt-1 text-sm text-stone-600">
        Use a demo account below, or your own registered account.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setError(null); }}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            placeholder="you@example.org"
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Password</span>
          <span className="relative mt-1 block">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null); }}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-16 text-sm"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute inset-y-0 right-0 px-3 text-sm font-medium text-emerald-700 hover:text-emerald-800"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </span>
        </label>
        <p className="text-right text-sm">
          <Link to="/reset-password" className="font-semibold text-emerald-700">
            Forgot password?
          </Link>
        </p>
        {resetNotice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{resetNotice}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {locked && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
            Too many failed attempts — try again in {lockLeft} seconds.
          </p>
        )}
        <button
          type="submit"
          disabled={busy || locked}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {busy ? 'Logging in…' : locked ? `Try again in ${lockLeft}s` : 'Log in'}
        </button>
        <p className="text-center text-sm text-stone-600">
          No account?{' '}
          <Link to="/register" className="font-semibold text-emerald-700">
            Register
          </Link>
        </p>
      </form>
      <div className="mt-4">
        <DemoCredentials onFill={(e, p) => { setEmail(e); setPassword(p); setError(null); }} />
      </div>
    </div>
  );
}
