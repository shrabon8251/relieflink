import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { DISTRICTS } from '../lib/districts';
import { fetchMyVolunteer, saveVolunteer } from '../lib/volunteers';
import type { Volunteer } from '../lib/volunteers';

// Volunteer signup (migrate-v09): one volunteer profile per user —
// a second save updates the same row. Name, phone and district are
// required; the phone uses the same Bangladesh-mobile rule as the
// profile form, because a volunteer must be reachable.
export default function VolunteerSignup() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(profile?.name ?? '');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState(profile?.district ?? 'Dhaka');
  const [upazila, setUpazila] = useState('');
  const [skills, setSkills] = useState('');
  const [available, setAvailable] = useState(true);
  const [existing, setExisting] = useState<Volunteer | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Volunteer | null>(null);

  // Prefill the form when the user already signed up — the save below
  // then updates that row instead of making a second one.
  useEffect(() => {
    if (!profile) return;
    let alive = true;
    fetchMyVolunteer(profile.id)
      .then((v) => {
        if (!alive) return;
        if (v) {
          setExisting(v);
          setName(v.name);
          setPhone(v.phone);
          setDistrict(v.district);
          setUpazila(v.upazila);
          setSkills(v.skills);
          setAvailable(v.available);
        }
      })
      .catch(() => {
        // Prefill is best-effort — a blank form still works.
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [profile]);

  if (!profile) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-600">Please log in to sign up as a volunteer.</p>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const savedVolunteer = await saveVolunteer(profile, {
        name,
        phone,
        district,
        upazila,
        skills,
        available,
      });
      setExisting(savedVolunteer);
      setSaved(savedVolunteer);
      // Show the stored value: the typed "+880..." is normalized to the
      // plain 11 digits on save, so the field must match the database.
      setPhone(savedVolunteer.phone);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <p className="text-sm text-stone-500">Loading…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-900">
        {existing ? 'Your volunteer profile' : 'Become a volunteer'}
      </h1>
      <p className="mt-1 text-sm text-stone-600">
        Volunteers help on the ground — carrying supplies, driving boats, giving first aid.
        Your name, district and skills are shown to logged-in users; your phone is shown
        only to logged-in users so NGOs can reach you.
      </p>

      {saved && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Saved — {saved.name}, {saved.district}
          {saved.upazila ? ` — ${saved.upazila}` : ''}.{' '}
          <Link to="/volunteers" className="font-semibold underline">
            Browse needs you can help with
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 flex max-w-xl flex-col gap-4">
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Contact number</span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 01712-345678"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          />
          <span className="mt-1 block text-xs text-stone-500">
            Required — NGOs call this number when they need help. Bangladeshi mobile number,
            11 digits starting with 01 (e.g. 01712-345678).
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">District</span>
          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            {DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Upazila</span>
          <input
            type="text"
            value={upazila}
            onChange={(e) => setUpazila(e.target.value)}
            placeholder="e.g. Sadar"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">
            Skills <span className="font-normal text-stone-500">(optional)</span>
          </span>
          <input
            type="text"
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            placeholder="e.g. driving, first aid, boat handling"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
          <input
            type="checkbox"
            checked={available}
            onChange={(e) => setAvailable(e.target.checked)}
            className="h-4 w-4"
          />
          Available to help right now
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? 'Saving…' : existing ? 'Update volunteer profile' : 'Sign up as a volunteer'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/volunteers')}
            className="rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Browse volunteers
          </button>
        </div>
      </form>
    </div>
  );
}
