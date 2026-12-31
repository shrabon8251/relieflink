import { useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, Popup, TileLayer } from 'react-leaflet';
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

const SEVERITY_FILL: Record<Severity, string> = {
  critical: '#dc2626',
  high: '#ea580c',
  moderate: '#ca8a04',
};

const NO_DATA_FILL = '#e7e5e4';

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

export default function AreaMap({ areas, height = 460 }: { areas: Area[]; height?: number }) {
  const [selected, setSelected] = useState<Selected | null>(null);

  const areaByDistrict = useMemo(() => {
    // A district can have several areas (e.g. a seeded flood area plus a
    // community-reported cold-wave area) — colour it by the worst one.
    const rank: Record<Severity, number> = { critical: 3, high: 2, moderate: 1 };
    const map = new Map<string, Area>();
    for (const a of areas) {
      const prev = map.get(a.district);
      if (!prev || rank[a.severity] > rank[prev.severity]) map.set(a.district, a);
    }
    return map;
  }, [areas]);

  // onEachFeature binds once when the layers are created (areas still
  // loading), so the click handler reads the map through a ref.
  const areaByDistrictRef = useRef(areaByDistrict);
  areaByDistrictRef.current = areaByDistrict;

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
        (e.target as Layer & { setStyle: (s: object) => void }).setStyle({
          weight: 1.5,
          fillOpacity: 0.75,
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

  // Framing: the two call sites share one wide, short frame (about
  // 1120x460 on desktop). fitBounds alone cannot show the whole country
  // readably there — Leaflet drops to zoom 6 and Bangladesh ends up 19%
  // of the frame (measured), with Feni 15px wide. So on wide screens the
  // map centres on Bangladesh at zoom 7 (38% of the frame, Feni 29x50px,
  // measured); on narrow screens fitBounds keeps the whole country
  // visible (60% of the frame at 390px, measured). maxBounds stops the
  // user panning away from Bangladesh either way.
  const wide = typeof window !== 'undefined' && window.innerWidth >= 768;

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 shadow-sm">
      <MapContainer
        {...(wide
          ? { center: [23.5, 90.8] as [number, number], zoom: 7 }
          : {
              bounds: [
                [20.34, 88.01],
                [26.63, 92.67],
              ] as [[number, number], [number, number]],
              boundsOptions: { padding: [12, 12] },
            })}
        maxBounds={[
          [19.9, 87.6],
          [27.0, 93.1],
        ]}
        maxBoundsViscosity={1.0}
        style={{ height, width: '100%' }}
        scrollWheelZoom={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <GeoJSON
          data={bdDistricts as unknown as FeatureCollection}
          style={styleFor}
          onEachFeature={onEachFeature}
        />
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
