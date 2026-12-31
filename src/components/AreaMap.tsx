import { useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, Marker, Popup, TileLayer, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import type { Layer, LeafletMouseEvent } from 'leaflet';
import type { Feature, FeatureCollection } from 'geojson';
import { Link } from 'react-router-dom';
import type { Area, Severity } from '../lib/types';
import { areaLabel, DISASTER_LABELS } from '../lib/types';
import bdDistricts from '../data/bd-districts.json';

// Choropleth map of Bangladesh: every district is drawn, affected districts
// are coloured by severity (red = critical), the rest stay light grey.
// Source: Bangladesh district boundaries (OpenStreetMap data, ODbL),
// simplified with mapshaper. District names differ in a few cases
// (Comilla vs Cumilla) — normalised below.
const NAME_ALIAS: Record<string, string> = {
  Comilla: 'Cumilla',
  Barisal: 'Barishal',
  Bogra: 'Bogura',
  Jessore: 'Jashore',
  Chittagong: 'Chattogram',
};

// Live rows written before the spelling fix still carry the old
// spellings (Brahamanbaria, Maulvibazar, Nawabganj) — translate them
// when keying areas by district, so a polygon still matches its area
// (fill + popup) until fix-district-spellings.sql renames the rows.
const LEGACY_DISTRICT: Record<string, string> = {
  Brahamanbaria: 'Brahmanbaria',
  Maulvibazar: 'Moulvibazar',
  Nawabganj: 'Chapai Nawabganj',
};

const SEVERITY_FILL: Record<Severity, string> = {
  critical: '#dc2626',
  high: '#ea580c',
  moderate: '#ca8a04',
};

const NO_DATA_FILL = '#e7e5e4';

// Invisible anchor for the affected-district labels: a 0x0 divIcon, so the
// permanent Tooltip below is the only thing drawn, centred on the area.
const EMPTY_ICON = L.divIcon({ className: '', html: '', iconSize: [0, 0] });

// True country bounds, measured from src/data/bd-districts.json
// (lon 88.009–92.68, lat 20.747–26.633; centre ≈ 23.69, 90.34).
const COUNTRY_BOUNDS: [[number, number], [number, number]] = [
  [20.747, 88.009],
  [26.633, 92.68],
];

function districtName(feature: Feature): string {
  const raw = (feature.properties as { ADM2_EN?: string } | null)?.ADM2_EN ?? '';
  return NAME_ALIAS[raw] ?? raw;
}

interface Selected {
  district: string;
  area: Area | null;
  lat: number;
  lng: number;
}

export default function AreaMap({ areas, height }: { areas: Area[]; height?: number }) {
  const [selected, setSelected] = useState<Selected | null>(null);

  const areaByDistrict = useMemo(() => {
    // A district can have several areas (e.g. a seeded flood area plus a
    // community-reported cold-wave area) — colour it by the worst one.
    const rank: Record<Severity, number> = { critical: 3, high: 2, moderate: 1 };
    const map = new Map<string, Area>();
    for (const a of areas) {
      const d = LEGACY_DISTRICT[a.district] ?? a.district;
      const prev = map.get(d);
      if (!prev || rank[a.severity] > rank[prev.severity]) map.set(d, a);
    }
    return map;
  }, [areas]);

  // onEachFeature binds once when the layers are created (areas still
  // loading), so the click handler reads the map through a ref.
  const areaByDistrictRef = useRef(areaByDistrict);
  areaByDistrictRef.current = areaByDistrict;

  // Fill and popup must never disagree: the GeoJSON layer is keyed by the
  // district->severity signature, so whenever the areas change the layer is
  // rebuilt and styleFor runs against the CURRENT areas — the same data the
  // click handler reads through the ref. (Without this, a fill computed from
  // an older areas snapshot could sit next to a popup that reads live data.)
  const severitySignature = useMemo(
    () =>
      [...areaByDistrict.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, a]) => `${d}:${a.severity}`)
        .join('|'),
    [areaByDistrict],
  );

  const styleFor = (feature?: Feature) => {
    const area = feature ? areaByDistrict.get(districtName(feature)) : undefined;
    const fill = area ? SEVERITY_FILL[area.severity] : NO_DATA_FILL;
    return {
      color: '#ffffff',
      weight: 1.5,
      fillColor: fill,
      fillOpacity: area ? 0.75 : 0.6,
    };
  };

  const onEachFeature = (feature: Feature, layer: Layer) => {
    layer.on({
      mouseover: (e: LeafletMouseEvent) => {
        (e.target as Layer & { setStyle: (s: object) => void }).setStyle({
          weight: 3,
          fillOpacity: 0.9,
        });
      },
      mouseout: (e: LeafletMouseEvent) => {
        // Restore this polygon's OWN style — no-data districts are 0.6, not
        // 0.75 (the old code left every hovered district at 0.75).
        const area = areaByDistrictRef.current.get(districtName(feature));
        (e.target as Layer & { setStyle: (s: object) => void }).setStyle({
          weight: 1.5,
          fillOpacity: area ? 0.75 : 0.6,
        });
      },
      click: (e: LeafletMouseEvent) => {
        const district = districtName(feature);
        const area = areaByDistrictRef.current.get(district) ?? null;
        setSelected({
          district,
          area,
          lat: area ? area.lat : e.latlng.lat,
          lng: area ? area.lng : e.latlng.lng,
        });
      },
    });
  };

  // Framing: the map always fits the whole country (fitBounds on the true
  // GeoJSON bounds, centre ≈ 23.69, 90.34). The previous zoom-7.5 centre
  // made Bangladesh 54% of the frame width but clipped the far north
  // (Panchagarh, 26.63 — its centre sat 44px above the frame, measured
  // live) and the far south (Cox's Bazar tip, 20.75 — 45px below the
  // frame). Bangladesh is a tall, narrow country, so in a wide frame it
  // can never fill the width — fitBounds trades width for showing every
  // district, which is what the map is for. The frame is 640px tall on
  // desktop because the country's Mercator height needs 588px at zoom 7.0
  // and only 580px fit in the old 600px frame, so Leaflet dropped to zoom
  // 6.5 (country 27% of the frame, measured); at 640px it holds zoom 7.0
  // (country ≈ 37% of the frame, measured). maxBounds stops the user
  // panning away from Bangladesh either way.
  const wide = typeof window !== 'undefined' && window.innerWidth >= 768;
  const frameHeight = height ?? (wide ? 640 : 460);

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 shadow-sm">
      <MapContainer
        bounds={COUNTRY_BOUNDS}
        boundsOptions={{ padding: [10, 10] }}
        zoomSnap={0.5}
        maxBounds={[
          [19.9, 87.6],
          [27.0, 93.1],
        ]}
        maxBoundsViscosity={1.0}
        style={{ height: frameHeight, width: '100%' }}
        scrollWheelZoom={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <GeoJSON
          key={severitySignature}
          data={bdDistricts as unknown as FeatureCollection}
          style={styleFor}
          onEachFeature={onEachFeature}
        />
        {/* English labels on the affected districts only (their area
            lat/lng is the district centre). The Tooltip is non-interactive
            (Leaflet tooltips ignore pointer events), so clicks still reach
            the polygon underneath and open its popup. Labels are staggered
            ±13px vertically (north-to-south order) so close neighbours
            like Feni and Noakhali (~30px apart at zoom 7) don't cover each
            other. */}
        {[...areaByDistrict.values()]
          .sort((a, b) => b.lat - a.lat)
          .map((a, i) => (
            <Marker key={a.id} position={[a.lat, a.lng]} icon={EMPTY_ICON} interactive={false}>
              <Tooltip permanent direction="center" offset={[0, i % 2 === 0 ? -13 : 13]}>
                {a.district}
              </Tooltip>
            </Marker>
          ))}
        {selected && (
          <Popup
            position={[selected.lat, selected.lng]}
            eventHandlers={{ remove: () => setSelected(null) }}
          >
            <div className="text-sm">
              {selected.area ? (
                <>
                  <p className="font-bold text-stone-900">{areaLabel(selected.area)}</p>
                  <p className="text-stone-600">
                    {DISASTER_LABELS[selected.area.disaster_type]} · {selected.area.severity}
                  </p>
                  <p className="text-stone-600">
                    {selected.area.families_affected.toLocaleString()} families affected
                  </p>
                  <Link
                    to={`/areas/${selected.area.id}`}
                    className="mt-1 inline-block font-semibold text-emerald-700"
                  >
                    View needs →
                  </Link>
                </>
              ) : (
                <>
                  <p className="font-bold text-stone-900">{selected.district}</p>
                  <p className="text-stone-600">No reported needs in this district yet.</p>
                </>
              )}
            </div>
          </Popup>
        )}
      </MapContainer>
      <div className="flex flex-wrap gap-4 border-t border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-red-600" /> Critical — needs help now
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-orange-600" /> High
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-yellow-600" /> Moderate
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-stone-200" /> No active reports
        </span>
        <span className="ml-auto">District boundaries © OpenStreetMap contributors</span>
      </div>
    </div>
  );
}
