import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { DISTRICTS } from '../lib/districts';
import type { Role } from '../lib/types';

export default function Register() {
  const { signUp } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<Role>('community');
  const [district, setDistrict] = useState('Feni');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // BUG 26: show-password toggles, mirroring Login's pattern exactly —
  // one toggle per password field, independent of each other.
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    // Client-side validation is the fix here: the signup trigger takes
    // the profile metadata as-is, so a whitespace-only name or a fake
    // district would otherwise reach the server unchecked.
    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!DISTRICTS.includes(district)) {
      setError('Please choose a district from the list.');
      return;
    }
    setBusy(true);
    const result = await signUp(name.trim(), email.trim(), password, role, district);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.needsEmailConfirmation) {
      setNotice('If this email is new, a confirmation link has been sent — check your inbox, then log in.');
      return;
    }
    // No navigate here on purpose (BUG-V35, same shape as Login): signUp
    // sets the profile before it returns, and RequireGuest already
    // redirects a signed-in user to /dashboard as soon as the profile
    // lands. A navigate here could fire after the user has already moved
    // on (e.g. to /admin) and yank them back to /dashboard.
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-bold text-stone-900">Register</h1>
      <p className="mt-1 text-sm text-stone-600">
        Join as a community member, NGO, donor or volunteer.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Your name / organisation name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            placeholder="e.g. Rahim Uddin or Feni Relief Foundation"
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Password</span>
          <span className="relative mt-1 block">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-16 text-sm"
              minLength={8}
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
          <span className="mt-1 block text-xs text-stone-500">
            At least 8 characters.
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Confirm password</span>
          <span className="relative mt-1 block">
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-16 text-sm"
              minLength={8}
              required
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((v) => !v)}
              className="absolute inset-y-0 right-0 px-3 text-sm font-medium text-emerald-700 hover:text-emerald-800"
              aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
            >
              {showConfirmPassword ? 'Hide' : 'Show'}
            </button>
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">I am joining as</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="community">Community member (affected area)</option>
            <option value="ngo">NGO</option>
            <option value="donor">Donor / Volunteer</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">District</span>
          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          >
            {DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="text-center text-sm text-stone-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-emerald-700">
            Log in
          </Link>
        </p>
      </form>
    </div>
  );
}
