import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import { useAuth } from '../lib/auth';
import { createArea, fetchAreas, postNeed } from '../lib/data';
import { DISTRICTS } from '../lib/districts';
import type { Area, DisasterType, NeedCategory, Severity, Urgency } from '../lib/types';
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

export default function PostNeed() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [areas, setAreas] = useState<Area[]>([]);
  const [areasLoading, setAreasLoading] = useState(true);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [areaId, setAreaId] = useState('');
  const [category, setCategory] = useState<NeedCategory>('food');
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState(100);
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
  }, []);

  // Moving the district moves the pin to that district's centre;
  // the user can then drag it to the exact village by clicking the map.
  useEffect(() => {
    setPin(districtCentre(district));
  }, [district]);

  const mapKey = useMemo(() => `pin-${district}`, [district]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setError('Your browser does not support location detection.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPin([pos.coords.latitude, pos.coords.longitude]);
        setLocating(false);
      },
      () => {
        setError('Could not get your location — tap the map to place the pin instead.');
        setLocating(false);
      },
      { timeout: 10000 },
    );
  };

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
    setBusy(true);
    setError(null);
    try {
      let targetAreaId = areaId;
      if (mode === 'new') {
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
        { area_id: targetAreaId, category, item: item.trim(), quantity, unit: unit.trim(), urgency },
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
              <label className="block">
                <span className="text-sm font-semibold text-stone-700">Upazila</span>
                <input
                  type="text"
                  value={upazila}
                  onChange={(e) => setUpazila(e.target.value)}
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
                onChange={(e) => setVillage(e.target.value)}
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
                  <PinPicker position={pin} onPick={(lat, lng) => setPin([lat, lng])} />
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
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              required
            />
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
        {error && <p className="text-sm text-red-600">{error}</p>}
        {areasLoading && (
          <p className="text-sm text-stone-500">Loading areas…</p>
        )}
        <button
          type="submit"
          disabled={busy || areasLoading || (mode === 'existing' && areas.length === 0)}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {areasLoading ? 'Loading areas…' : busy ? 'Posting…' : 'Post this need'}
        </button>
      </form>
    </div>
  );
}
