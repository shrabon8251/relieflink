import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

// Forgot password, in two states:
// 1. Request form — email in, reset link out. The notice is neutral
//    on purpose: it never reveals whether the address has an account
//    (same anti-enumeration rule as the register flow).
// 2. Set-new-password form — shown when the page loads with a recovery
//    link (#access_token=...&type=recovery). Supabase puts the session
//    in the URL hash and the client auto-detects it at startup, so
//    getSession() on mount finds the recovery session.
// Demo mode (no Supabase configured) shows the same request notice
// without sending anything, and shows the reset form when the recovery
// hash is simulated — submitting it explains demo mode instead of
// pretending a password changed.
// Honest limits: the reset email goes to the user's REAL email, so
// the demo accounts (relieflink.demo) have no mailbox and cannot use
// this flow — judges keep using the demo Fill buttons on /login. The
// project uses Supabase built-in mail, so the email comes from
// Supabase's default sender.

type Mode = 'request' | 'reset' | 'invalid';

export default function ResetPassword() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('request');
  const [checking, setChecking] = useState(false);
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A recovery link lands here with type=recovery in the hash.
  useEffect(() => {
    if (!window.location.hash.includes('type=recovery')) return;
    if (!isSupabaseConfigured || !supabase) {
      // Demo mode: no client, so no session to read — show the form
      // so the flow can be reviewed; submit explains demo mode.
      setMode('reset');
      return;
    }
    setChecking(true);
    supabase.auth.getSession().then(({ data }) => {
      setChecking(false);
      // No session = the link expired or was already used.
      setMode(data.session ? 'reset' : 'invalid');
    });
  }, []);

  const handleRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    setBusy(true);
    if (supabase) {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      setBusy(false);
      // Neutral either way — even a mail failure must not leak
      // whether the address has an account.
      void error;
      setNotice('If an account exists for this email, a reset link has been sent — check your inbox.');
      return;
    }
    // Demo mode: no Supabase, so no email can be sent. Same neutral
    // notice, never a crash.
    setBusy(false);
    setNotice('If an account exists for this email, a reset link has been sent — check your inbox.');
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!supabase) {
      setError('Demo mode — connect Supabase to reset a real password.');
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setBusy(false);
      setError(error.message);
      return;
    }
    // The recovery session is still signed in; sign out so the user
    // lands on /login (RequireGuest would bounce a signed-in user to
    // /dashboard) and can log in with the new password.
    await supabase.auth.signOut();
    setBusy(false);
    navigate('/login', { state: { notice: 'Password updated — log in with your new password.' } });
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-bold text-stone-900">Reset password</h1>
      {checking ? (
        <p className="mt-6 text-sm text-stone-500">Checking your reset link…</p>
      ) : mode === 'reset' ? (
        <>
          <p className="mt-1 text-sm text-stone-600">
            Choose a new password for your account.
          </p>
          <form onSubmit={handleReset} className="mt-6 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">New password</span>
              <span className="relative mt-1 block">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); setError(null); }}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-16 text-sm"
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 px-3 text-sm font-medium text-emerald-700 hover:text-emerald-800"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                >
                  {showNewPassword ? 'Hide' : 'Show'}
                </button>
              </span>
              <span className="mt-1 block text-xs text-stone-500">
                At least 8 characters.
              </span>
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">Confirm new password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => { setConfirmPassword(e.target.value); setError(null); }}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                minLength={8}
                required
              />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? 'Updating…' : 'Update password'}
            </button>
            <p className="text-center text-sm text-stone-600">
              <Link to="/login" className="font-semibold text-emerald-700">
                Back to log in
              </Link>
            </p>
          </form>
        </>
      ) : mode === 'invalid' ? (
        <div className="mt-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-red-600">
            This reset link is invalid or has expired.
          </p>
          <button
            type="button"
            onClick={() => setMode('request')}
            className="mt-4 w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
          >
            Request a new reset link
          </button>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm text-stone-600">
            Enter the email you registered with and we will send you a link to set a new password.
          </p>
          <form onSubmit={handleRequest} className="mt-6 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(null); setNotice(null); }}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                placeholder="you@example.org"
                required
              />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? 'Sending…' : 'Send reset link'}
            </button>
            <p className="text-center text-sm text-stone-600">
              <Link to="/login" className="font-semibold text-emerald-700">
                Back to log in
              </Link>
            </p>
          </form>
        </>
      )}
    </div>
  );
}
