import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import DemoCredentials from '../components/DemoCredentials';
import { useAuth } from '../lib/auth';

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await signIn(email.trim(), password);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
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
          <input
            type="password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError(null); }}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {busy ? 'Logging in…' : 'Log in'}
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
