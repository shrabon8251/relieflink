import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import { useAuth } from '../lib/auth';
import { createArea, fetchAreas, fetchNeeds, postNeed } from '../lib/data';
import { findSimilarNeeds } from '../lib/duplicateCheck';
import { remainingQty } from '../lib/priority';
import { DISTRICTS } from '../lib/districts';
import type { Area, DisasterType, Need, NeedCategory, Severity, Urgency } from '../lib/types';
import { areaLabel, DISASTER_LABELS } from '../lib/types';
import bdDistricts from '../data/bd-districts.json';

// Map data uses the old spellings (Comilla, Barisal...) — map them back
// to find a district's polygon for its centre point.
const REVERSE_ALIAS: Record<string, string> = {
  Cumilla: 'Comilla',
  Barishal: 'Barisal',
  Bogura: 'Bogra',
  Jashore: 'Jessore',
  Chattogram: 'Chittagong',
};

function districtCentre(district: string): [number, number] {
  const raw = REVERSE_ALIAS[district] ?? district;
  type Ring = [number, number][];
  type Polygon = Ring[];
  const feature = (
    bdDistricts as unknown as {
      features: { properties: { ADM2_EN?: string }; geometry: { type: string; coordinates: Polygon | Polygon[] } }[];
    }
  ).features.find((f) => f.properties.ADM2_EN === raw);
  if (!feature) return [23.9, 90.4];
  // Average every point of every ring — good enough for a starting pin.
  const polys: Polygon[] =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates as Polygon]
      : (feature.geometry.coordinates as Polygon[]);
  let lat = 0;
  let lng = 0;
  let n = 0;
  for (const poly of polys) {
    for (const ring of poly) {
      for (const [x, y] of ring) {
        lng += x;
        lat += y;
        n += 1;
      }
    }
  }
  return n > 0 ? [lat / n, lng / n] : [23.9, 90.4];
}

function PinPicker({
  position,
  onPick,
}: {
  position: [number, number];
  onPick: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click: (e) => onPick(e.latlng.lat, e.latlng.lng),
  });
  return <Marker position={position} />;
}

// --- Map-click auto-fill (reverse geocoding) ------------------------------
// Best-effort only: a failed lookup must never block posting. The browser
// sends Referer automatically, which satisfies Nominatim's identification
// requirement — do NOT set a User-Agent header, browsers forbid it.
type NominatimAddress = {
  state_district?: string;
  county?: string;
  city?: string;
  town?: string;
  municipality?: string;
  village?: string;
  hamlet?: string;
  suburb?: string;
  neighbourhood?: string;
  country_code?: string;
};

async function reverseGeocode(lat: number, lng: number): Promise<NominatimAddress | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { address?: NominatimAddress };
    return data.address ?? null;
  } catch {
    return null;
  }
}

// Nominatim names don't always match the app's 64-district list
// (old spellings, transliteration variants) — map the known ones.
// The old-spelling keys (brahamanbaria, maulvibazar, nawabganj) stay:
// Nominatim can still return the old spellings, and they must resolve
// to the corrected names.
const DISTRICT_ALIASES: Record<string, string> = {
  comilla: 'Cumilla',
  barisal: 'Barishal',
  bogra: 'Bogura',
  jessore: 'Jashore',
  chittagong: 'Chattogram',
  brahmanbaria: 'Brahmanbaria',
  brahamanbaria: 'Brahmanbaria',
  'chapai nawabganj': 'Chapai Nawabganj',
  chapainawabganj: 'Chapai Nawabganj',
  nawabganj: 'Chapai Nawabganj',
  khagrachari: 'Khagrachhari',
  moulvibazar: 'Moulvibazar',
  maulvibazar: 'Moulvibazar',
  netrokona: 'Netrakona',
  jhalokathi: 'Jhalokati',
};

// Lowercase, drop "District"/"Zila" suffixes (including "Hill District",
// as in "Khagrachari Hill District"), normalise apostrophes.
function normalizeName(raw: string): string {
  return raw
    .replace(/[’‘]/g, "'")
    .replace(/\s+(hill\s+)?(district|zila|zela)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function matchDistrict(raw: string | undefined): string | null {
  if (!raw) return null;
  const key = normalizeName(raw);
  const aliased = DISTRICT_ALIASES[key] ?? key;
  return DISTRICTS.find((d) => normalizeName(d) === normalizeName(aliased)) ?? null;
}

// Same cleanup as normalizeName, but keeps the original casing for display.
function cleanPlaceName(raw: string): string {
  return raw
    .replace(/[’‘]/g, "'")
    .replace(/\s+(hill\s+)?(district|zila|zela)\s*$/i, '')
    .trim();
}

export default function PostNeed() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [areas, setAreas] = useState<Area[]>([]);
  const [allNeeds, setAllNeeds] = useState<Need[]>([]);
  const [areasLoading, setAreasLoading] = useState(true);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [areaId, setAreaId] = useState('');
  const [category, setCategory] = useState<NeedCategory>('food');
  const [item, setItem] = useState('');
  // The quantity is a STRING, not a number — same strict rule as the
  // commit form (NeedCard): Number(e.target.value) silently rewrites
  // typed text ("-5" became 5, "1e3" became 1000). Digits only
  // (^[0-9]+$), at least 1; anything else shows an inline error and
  // blocks submit.
  const [quantity, setQuantity] = useState('100');
  const [unit, setUnit] = useState('packets');
  const [urgency, setUrgency] = useState<Urgency>('high');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // New-area fields — any location in Bangladesh, down to the village.
  const [district, setDistrict] = useState(
    profile?.district && DISTRICTS.includes(profile.district) ? profile.district : 'Feni',
  );
  const [upazila, setUpazila] = useState('');
  const [village, setVillage] = useState('');
  const [disasterType, setDisasterType] = useState<DisasterType>('flood');
  const [severity, setSeverity] = useState<Severity>('high');
  const [families, setFamilies] = useState(500);
  const [pin, setPin] = useState<[number, number]>(() => districtCentre('Feni'));
  const [locating, setLocating] = useState(false);
  // Map-click auto-fill: which fields the user has typed into themselves
  // (those are never overwritten), and the geocode request state.
  const touchedRef = useRef({ district: false, upazila: false, village: false });
  const geoSeqRef = useRef(0);
  // Which fields the last auto-fill wrote. A new pin clears a previously
  // auto-filled field the new lookup cannot fill, so a stale place name
  // from the old pin never lingers next to the new one.
  const autoFilledRef = useRef({ district: false, upazila: false, village: false });
  // When auto-fill changes the district, the pin must stay where the user
  // clicked — the district-change effect below normally re-centres it.
  const skipRecentreRef = useRef(false);
  const districtRef = useRef(district);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'loading' | 'filled' | 'unmatched'>('idle');
  const [geoNote, setGeoNote] = useState<string | null>(null);

  useEffect(() => {
    fetchAreas()
      .then((a) => {
        setAreas(a);
        if (a.length > 0) setAreaId(a[0].id);
      })
      .catch(() => {
        // Areas failed to load — the form still renders, but the submit
        // button stays gated until a retry loads them (see below).
        setAreas([]);
      })
      .finally(() => setAreasLoading(false));
    // Needs for the duplicate warning only — a failed load just means
    // no warning shows, never a blocked post.
    fetchNeeds()
      .then((n) => setAllNeeds(n))
      .catch(() => setAllNeeds([]));
  }, []);

  // Moving the district moves the pin to that district's centre;
  // the user can then drag it to the exact village by clicking the map.
  useEffect(() => {
    districtRef.current = district;
  }, [district]);

  useEffect(() => {
    if (skipRecentreRef.current) {
      skipRecentreRef.current = false;
      return;
    }
    setPin(districtCentre(district));
  }, [district]);

  // An unmatched pin leaves the previous pin's place names stale: the
  // district / upazila on screen belong to the old pin, not this one.
  // Clear them (and drop the "typed" flags, so a later click inside an
  // affected area can auto-fill them again). The pin itself stays where
  // the user clicked — skip the district-change recentre.
  const clearPlaceFields = () => {
    skipRecentreRef.current = true;
    setDistrict('');
    autoFilledRef.current.district = false;
    touchedRef.current.district = false;
    setUpazila('');
    autoFilledRef.current.upazila = false;
    touchedRef.current.upazila = false;
    if (autoFilledRef.current.village && !touchedRef.current.village) {
      setVillage('');
      autoFilledRef.current.village = false;
    }
  };

  // Drop a pin (map click or "Use my current location") and try to fill
  // the district / upazila / village from the map location. Manual edits
  // always win: a field the user typed into is never overwritten.
  const autoFillFromPin = async (lat: number, lng: number) => {
    const seq = ++geoSeqRef.current;
    setGeoStatus('loading');
    setGeoNote(null);
    const address = await reverseGeocode(lat, lng);
    if (seq !== geoSeqRef.current) return; // a newer click superseded this one
    if (!address) {
      clearPlaceFields();
      setGeoStatus('unmatched');
      setGeoNote('No area match for this pin — please fill in the district and upazila yourself.');
      return;
    }
    // Never auto-fill place names from another country (a click near the
    // border can land across it) — this is a Bangladesh relief form.
    if (address.country_code && address.country_code !== 'bd') {
      clearPlaceFields();
      setGeoStatus('unmatched');
      setGeoNote('This pin is outside Bangladesh — please pick a location inside the country.');
      return;
    }
    const districtHit = matchDistrict(address.state_district ?? address.county);
    const upazilaHit =
      address.city ??
      address.town ??
      address.municipality ??
      (address.county ? cleanPlaceName(address.county) : undefined);
    const villageHit =
      address.village ?? address.hamlet ?? address.suburb ?? address.neighbourhood;
    // A new pin replaces the previous auto-fill: clear auto-filled fields
    // this lookup cannot fill. User-typed fields are never cleared.
    if (!districtHit && autoFilledRef.current.district && !touchedRef.current.district) {
      skipRecentreRef.current = true;
      setDistrict('');
      autoFilledRef.current.district = false;
    }
    if (autoFilledRef.current.upazila && !touchedRef.current.upazila && !upazilaHit) {
      setUpazila('');
      autoFilledRef.current.upazila = false;
    }
    if (autoFilledRef.current.village && !touchedRef.current.village && !villageHit) {
      setVillage('');
      autoFilledRef.current.village = false;
    }
    const filled: string[] = [];
    if (districtHit && districtHit !== districtRef.current && !touchedRef.current.district) {
      skipRecentreRef.current = true;
      setDistrict(districtHit);
      autoFilledRef.current.district = true;
      filled.push(districtHit);
    }
    if (upazilaHit && !touchedRef.current.upazila) {
      setUpazila(upazilaHit);
      autoFilledRef.current.upazila = true;
      filled.push(upazilaHit);
    }
    if (villageHit && !touchedRef.current.village) {
      setVillage(villageHit);
      autoFilledRef.current.village = true;
      filled.push(villageHit);
    }
    if (filled.length > 0) {
      setGeoStatus('filled');
      setGeoNote(
        `Auto-filled from the map: ${[...new Set(filled)].join(' · ')}. You can still edit any field.`,
      );
    } else {
      // Nothing matched this pin — the old place names are stale, not
      // the user's choice for this pin. Clear them (the note says so).
      clearPlaceFields();
      setGeoStatus('unmatched');
      setGeoNote('No area match for this pin — please fill in the district and upazila yourself.');
    }
  };

  const handlePinPick = (lat: number, lng: number) => {
    setPin([lat, lng]);
    void autoFillFromPin(lat, lng);
  };

  const mapKey = useMemo(() => `pin-${district}`, [district]);

  const dupDistrict = useMemo(
    () =>
      mode === 'existing'
        ? (areas.find((a) => a.id === areaId)?.district ?? '')
        : district,
    [mode, areas, areaId, district],
  );
  const similar = useMemo(
    () => findSimilarNeeds({ district: dupDistrict, category, item }, allNeeds),
    [dupDistrict, category, item, allNeeds],
  );

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setError('Your browser does not support location detection.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handlePinPick(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
      },
      () => {
        setError('Could not get your location — tap the map to place the pin instead.');
        setLocating(false);
      },
      { timeout: 10000 },
    );
  };

  // Strict integer rule for the quantity field (see the state comment):
  // parsed only from digits-only text, never coerced with Number().
  const qtyDigits = /^[0-9]+$/.test(quantity);
  const parsedQty = qtyDigits ? parseInt(quantity, 10) : NaN;
  const quantityValid = qtyDigits && parsedQty >= 1;
  const quantityError =
    quantity === ''
      ? 'Enter a quantity.'
      : !qtyDigits
        ? 'Enter a whole number using digits only — no minus sign, decimals or letters.'
        : parsedQty < 1
          ? 'Enter a quantity of at least 1.'
          : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    // Belt-and-braces with the RequireCommunity route guard: posting is a
    // Community-only job. Checking here, before createArea, also stops a
    // non-community submit from leaving an orphan area behind (creating an
    // area is allowed for any logged-in user; the need insert would fail).
    if (profile.role !== 'community') {
      setError('Only community accounts can post a need.');
      return;
    }
    if (!quantityValid) {
      setError('Enter a whole number for the quantity — digits only, at least 1.');
      return;
    }
    // Contact-number gate, before createArea: a need without a way to
    // reach the poster is useless to NGOs, and creating the area first
    // would leave an orphan area behind. Send the user to /profile —
    // postNeed throws the same way as a backstop.
    if (!profile.phone || !profile.phone.trim()) {
      navigate('/profile', {
        state: { notice: 'Contact number add koro — tarpor donation request/commit korte parba' },
      });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let targetAreaId = areaId;
      if (mode === 'new') {
        // The district can be empty after an unmatched map pin cleared
        // it — never create an area without one (the select's `required`
        // only guards the DOM value, which can drift from this state).
        if (!district) throw new Error('Please pick a district from the list.');
        if (!upazila.trim()) throw new Error('Please write the upazila name.');
        const area = await createArea({
          district,
          upazila: upazila.trim(),
          village: village.trim() || null,
          disaster_type: disasterType,
          severity,
          families_affected: families,
          lat: pin[0],
          lng: pin[1],
        });
        targetAreaId = area.id;
      }
      await postNeed(
        { area_id: targetAreaId, category, item: item.trim(), quantity: parsedQty, unit: unit.trim(), urgency },
        profile,
      );
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the need.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <h1 className="text-3xl font-bold text-stone-900">Post a need</h1>
      <p className="mt-1 text-sm text-stone-600">
        Tell NGOs and donors exactly what your area needs. Be specific — it helps them respond faster.
      </p>

      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={() => setMode('existing')}
          className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${
            mode === 'existing'
              ? 'bg-emerald-700 text-white'
              : 'bg-white text-stone-700 ring-1 ring-stone-300'
          }`}
        >
          An area already listed
        </button>
        <button
          type="button"
          onClick={() => setMode('new')}
          className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${
            mode === 'new'
              ? 'bg-emerald-700 text-white'
              : 'bg-white text-stone-700 ring-1 ring-stone-300'
          }`}
        >
          My area is not listed
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        {mode === 'existing' ? (
          <label className="block">
            <span className="text-sm font-semibold text-stone-700">Affected area</span>
            <select
              value={areaId}
              onChange={(e) => setAreaId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              required
            >
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {areaLabel(a)} ({DISASTER_LABELS[a.disaster_type]}, {a.severity})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              Anywhere in Bangladesh — pick your district, write the upazila and village,
              and drop a pin on the map. The new area appears on the dashboard right away.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-sm font-semibold text-stone-700">District</span>
                <select
                  value={district}
                  onChange={(e) => {
                    touchedRef.current.district = true;
                    autoFilledRef.current.district = false;
                    setDistrict(e.target.value);
                    // Move the pin in the same render, so the map — which
                    // remounts on a district change — recentres on the new
                    // district instead of the old pin. (Without this, the
                    // map view stayed put and the next click landed in the
                    // previous district, sometimes across the border.)
                    setPin(districtCentre(e.target.value));
                  }}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  required
                >
                  {/* The map can clear the district (an unmatched pin) — the
                      empty value needs a real option to match, or the
                      browser shows the first district (Bagerhat) while the
                      state is empty, and `required` stops blocking the
                      submit. A placeholder option keeps the two in sync. */}
                  <option value="">Select a district…</option>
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
                  onChange={(e) => {
                    touchedRef.current.upazila = true;
                    autoFilledRef.current.upazila = false;
                    setUpazila(e.target.value);
                  }}
                  placeholder="e.g. Pirgachha"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  required
                />
              </label>
            </div>
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">
                Village / Para / Moholla <span className="font-normal text-stone-500">(optional)</span>
              </span>
              <input
                type="text"
                value={village}
                onChange={(e) => {
                  touchedRef.current.village = true;
                  autoFilledRef.current.village = false;
                  setVillage(e.target.value);
                }}
                placeholder="e.g. Kandi village"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-sm font-semibold text-stone-700">Disaster</span>
                <select
                  value={disasterType}
                  onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  {(Object.keys(DISASTER_LABELS) as DisasterType[]).map((t) => (
                    <option key={t} value={t}>
                      {DISASTER_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-semibold text-stone-700">Severity</span>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as Severity)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="critical">Critical — needs help now</option>
                  <option value="high">High</option>
                  <option value="moderate">Moderate</option>
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">Families affected</span>
              <input
                type="number"
                min={1}
                value={families}
                onChange={(e) => setFamilies(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                required
              />
            </label>
            <div>
              <span className="text-sm font-semibold text-stone-700">Exact location — tap the map to place the pin</span>
              <div className="mt-1 overflow-hidden rounded-lg border border-stone-300">
                <MapContainer
                  key={mapKey}
                  center={pin}
                  zoom={9}
                  style={{ height: 240, width: '100%' }}
                  scrollWheelZoom={false}
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <PinPicker position={pin} onPick={handlePinPick} />
                </MapContainer>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-stone-500">
                  Pin: {pin[0].toFixed(4)}, {pin[1].toFixed(4)}
                </span>
                <button
                  type="button"
                  onClick={useMyLocation}
                  disabled={locating}
                  className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-700 ring-1 ring-stone-300 hover:bg-stone-200 disabled:opacity-50"
                >
                  {locating ? 'Locating…' : '📍 Use my current location'}
                </button>
              </div>
              {geoStatus === 'loading' && (
                <p className="mt-1 text-xs text-stone-500">Locating area from the pin…</p>
              )}
              {geoStatus === 'filled' && geoNote && (
                <p className="mt-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  {geoNote}
                </p>
              )}
              {geoStatus === 'unmatched' && geoNote && (
                <p className="mt-1 text-xs text-stone-500">{geoNote}</p>
              )}
            </div>
          </>
        )}
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Category</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as NeedCategory)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="food">Food</option>
            <option value="water">Water</option>
            <option value="medicine">Medicine</option>
            <option value="shelter">Shelter</option>
            <option value="boat">Boat / Rescue</option>
            <option value="clothes">Clothes</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">What is needed?</span>
          <input
            type="text"
            value={item}
            onChange={(e) => setItem(e.target.value)}
            placeholder="e.g. Dry food packets"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            required
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-sm font-semibold text-stone-700">Quantity</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              required
            />
            {quantityError && <p className="mt-1 text-xs text-red-600">{quantityError}</p>}
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-stone-700">Unit</span>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="packets, litres, kits…"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              required
            />
          </label>
        </div>
        <label className="block">
          <span className="text-sm font-semibold text-stone-700">Urgency</span>
          <select
            value={urgency}
            onChange={(e) => setUrgency(e.target.value as Urgency)}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="urgent">Urgent — needed now</option>
            <option value="high">High — needed within days</option>
            <option value="normal">Normal — needed this week</option>
          </select>
        </label>
        {similar.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
            <p className="text-sm font-bold text-amber-900">A similar need is already open</p>
            <p className="mt-1 text-sm text-amber-800">
              This looks like a need NGOs may already be responding to. Check it first —
              or post anyway if this is a different need.
            </p>
            <ul className="mt-2 space-y-2">
              {similar.map(({ need }) => (
                <li key={need.id} className="rounded-lg bg-white px-3 py-2 ring-1 ring-amber-200">
                  <span className="block text-sm font-semibold text-stone-800">{need.item}</span>
                  <span className="block text-xs text-stone-600">
                    {need.area ? areaLabel(need.area) : 'Unknown area'} · {remainingQty(need)}{' '}
                    {need.unit} still needed
                  </span>
                  <Link to={`/areas/${need.area_id}`} className="text-xs font-semibold text-emerald-700 underline">
                    View existing need
                  </Link>
                </li>
              ))}
            </ul>
            <button
              type="submit"
              disabled={busy || areasLoading || (mode === 'existing' && areas.length === 0) || !quantityValid}
              className="mt-3 w-full rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Post anyway — this is a different need
            </button>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {areasLoading && (
          <p className="text-sm text-stone-500">Loading areas…</p>
        )}
        <button
          type="submit"
          disabled={busy || areasLoading || (mode === 'existing' && areas.length === 0) || !quantityValid}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {areasLoading ? 'Loading areas…' : busy ? 'Posting…' : 'Post this need'}
        </button>
      </form>
    </div>
  );
}
