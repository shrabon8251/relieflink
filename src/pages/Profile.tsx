import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import {
  MAX_AVATAR_BYTES,
  fetchProfileById,
  hasCommittedToOwner,
  maskEmail,
  maskPhone,
  removeProfilePhoto,
  updateProfile,
  uploadProfilePhoto,
} from '../lib/data';
import Avatar from '../components/Avatar';
import { DISTRICTS } from '../lib/districts';
import type { Profile } from '../lib/types';

const ROLE_LABELS: Record<string, string> = {
  community: 'Community',
  ngo: 'NGO',
  donor: 'Donor',
  admin: 'Admin',
};

export default function Profile() {
  const { profile, refreshProfile } = useAuth();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  // The post / commit phone gate redirects here with a notice in state.
  // History state survives a page refresh, so the notice must be gated
  // on the profile still lacking a number — otherwise it stays on screen
  // after a successful save (and after a refresh), even though the
  // number is saved. handleSave already refreshes the profile, so the
  // fresh phone hides the notice as soon as the save lands.
  const notice = (location.state as { notice?: string } | null)?.notice ?? null;
  const showNotice = Boolean(notice && profile && !profile.phone?.trim());

  // A public view of someone else's profile.
  const [other, setOther] = useState<Profile | null>(null);
  const [otherLoading, setOtherLoading] = useState(false);
  const [otherMissing, setOtherMissing] = useState(false);
  // Profile privacy (bug 41): contact is shown in full only to the owner,
  // an admin, or someone who committed relief to one of this person's
  // needs. Null while the commitment check is still running.
  const [canSeeContact, setCanSeeContact] = useState<boolean | null>(null);

  // Own-profile form state, seeded from the signed-in profile.
  const [name, setName] = useState(profile?.name ?? '');
  const [orgName, setOrgName] = useState(profile?.org_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [district, setDistrict] = useState(profile?.district ?? 'Dhaka');
  const [about, setAbout] = useState(profile?.about ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Profile photo state (migrate-v07).
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoSaved, setPhotoSaved] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const viewingOther = Boolean(id && profile && id !== profile.id);

  useEffect(() => {
    if (!viewingOther || !id || !profile) return;
    setOtherLoading(true);
    setOtherMissing(false);
    setCanSeeContact(null);
    Promise.all([fetchProfileById(id), hasCommittedToOwner(profile.id, id)])
      .then(([p, committed]) => {
        if (p) {
          setOther(p);
          setCanSeeContact(profile.role === 'admin' || committed);
        } else {
          setOtherMissing(true);
        }
      })
      .catch(() => setOtherMissing(true))
      .finally(() => setOtherLoading(false));
  }, [viewingOther, id, profile]);

  // Looking at your own id through /profile/:id is the same page as
  // /profile — keep one canonical edit URL.
  if (id && profile && id === profile.id) {
    return <Navigate to="/profile" replace />;
  }

  if (viewingOther) {
    if (otherLoading || (other && canSeeContact === null)) {
      return <p className="mx-auto max-w-xl px-4 py-12 text-sm text-stone-500">Loading profile…</p>;
    }
    if (otherMissing || !other) {
      return (
        <div className="mx-auto max-w-xl px-4 py-12">
          <h1 className="text-2xl font-bold text-stone-900">Profile not found</h1>
          <p className="mt-1 text-sm text-stone-600">No user with this profile exists.</p>
          <Link to="/dashboard" className="mt-4 inline-block text-sm font-medium text-emerald-700 hover:underline">
            ← Back to dashboard
          </Link>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <Avatar name={other.org_name || other.name} avatarUrl={other.avatar_url} size="lg" />
              <div>
                <h1 className="text-2xl font-bold text-stone-900">{other.name}</h1>
                {other.org_name && (
                  <p className="mt-0.5 text-sm font-medium text-stone-700">{other.org_name}</p>
                )}
              </div>
            </div>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold capitalize text-emerald-800">
              {ROLE_LABELS[other.role] ?? other.role}
            </span>
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            {other.district && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-stone-500">District</dt>
                <dd className="text-stone-800">{other.district}</dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-stone-500">Contact</dt>
              <dd className="text-stone-800">
                {other.phone ? (
                  canSeeContact ? (
                    <a href={`tel:${other.phone}`} className="font-medium text-emerald-700 hover:underline">
                      {other.phone}
                    </a>
                  ) : (
                    <span>{maskPhone(other.phone)}</span>
                  )
                ) : (
                  <span className="text-stone-500">No contact number added yet</span>
                )}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-stone-500">Email</dt>
              <dd className="text-stone-800">{canSeeContact ? other.email : maskEmail(other.email)}</dd>
            </div>
          </dl>
          {!canSeeContact && (
            <p className="mt-4 rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-600">
              Contact details are shared once you commit to help them.
            </p>
          )}
          {other.about && (
            <p className="mt-4 rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700">{other.about}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mt-4 text-sm font-medium text-emerald-700 hover:underline"
        >
          ← Back
        </button>
      </div>
    );
  }

  if (!profile) {
    return <p className="mx-auto max-w-xl px-4 py-12 text-sm text-stone-500">Loading profile…</p>;
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateProfile(profile.id, {
        name: name.trim(),
        org_name: orgName.trim() || null,
        phone: phone.trim() || null,
        district: district || null,
        about: about.trim() || null,
      });
      // The saved phone comes back normalized (plain 11 digits) — keep
      // the field in sync with what is stored.
      setPhone(updated.phone ?? '');
      await refreshProfile();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the profile.');
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async () => {
    if (!photoFile) return;
    setPhotoBusy(true);
    setPhotoError(null);
    setPhotoSaved(false);
    try {
      await uploadProfilePhoto(profile.id, photoFile);
      await refreshProfile();
      setPhotoFile(null);
      setFileInputKey((k) => k + 1);
      setPhotoSaved(true);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not upload the photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handlePhotoRemove = async () => {
    setPhotoBusy(true);
    setPhotoError(null);
    setPhotoSaved(false);
    try {
      await removeProfilePhoto(profile.id);
      await refreshProfile();
      setPhotoFile(null);
      setFileInputKey((k) => k + 1);
      setPhotoSaved(true);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not remove the photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <h1 className="text-3xl font-bold text-stone-900">My profile</h1>
      <p className="mt-1 text-sm text-stone-600">
        NGOs and communities see this before any donation — add your contact number so they can reach you.
      </p>

      {showNotice && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>
      )}
      {saved && (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {phone.trim()
            ? 'Saved — you can now post needs and commit relief.'
            : 'Saved — add a contact number before posting a need or committing relief.'}
        </p>
      )}

      <form onSubmit={handleSave} className="mt-6 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <div>
          <span className="text-sm font-semibold text-stone-700">Profile photo</span>
          <div className="mt-2 flex items-center gap-4">
            <Avatar name={profile.org_name || profile.name} avatarUrl={profile.avatar_url} size="lg" />
            <div className="min-w-0 flex-1">
              <input
                key={fileInputKey}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  setPhotoFile(e.target.files?.[0] ?? null);
                  setPhotoError(null);
                  setPhotoSaved(false);
                }}
                className="block w-full max-w-full text-sm text-stone-600 file:mr-2 file:rounded-lg file:border-0 file:bg-emerald-700 file:px-3 file:py-2 file:text-sm file:font-bold file:text-white hover:file:bg-emerald-800"
              />
              <p className="mt-1 text-xs text-stone-500">
                JPG or PNG, up to {(MAX_AVATAR_BYTES / (1024 * 1024)).toFixed(0)} MB. Shown to NGOs and
                communities on your profile.
              </p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePhotoUpload}
              disabled={!photoFile || photoBusy}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {photoBusy ? 'Uploading…' : 'Upload photo'}
            </button>
            {profile.avatar_url && (
              <button
                type="button"
                onClick={handlePhotoRemove}
                disabled={photoBusy}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                Remove photo
              </button>
            )}
          </div>
          {photoError && <p className="mt-2 text-sm text-red-600">{photoError}</p>}
          {photoSaved && <p className="mt-2 text-sm text-emerald-700">Photo updated.</p>}
        </div>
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
          <span className="text-sm font-semibold text-stone-700">
            Organization <span className="font-normal text-stone-500">(for NGOs — optional)</span>
          </span>
          <input
            type="text"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="e.g. Feni Relief Foundation"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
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
          />
          <span className="mt-1 block text-xs text-stone-500">
            Required before posting a need or committing relief — other NGOs and communities use it to reach you.
            Bangladeshi mobile number, 11 digits starting with 01 (e.g. 01712-345678).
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
          <span className="text-sm font-semibold text-stone-700">
            About <span className="font-normal text-stone-500">(optional)</span>
          </span>
          <textarea
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            placeholder="A short description of your NGO or community — what you do, where you work."
            rows={3}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save profile'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Back to dashboard
          </button>
        </div>
      </form>
    </div>
  );
}
