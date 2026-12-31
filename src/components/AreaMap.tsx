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

export default function AreaMap({ areas, height }: { areas: Area[]; height?: number }) {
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

  // Framing: the two call sites share one wide frame (about 1120px on
  // desktop). fitBounds alone cannot show the whole country readably there
  // — Leaflet drops to zoom 6 and Bangladesh ends up 19% of the frame
  // (measured), with Feni 15px wide. The old zoom-7 centre was no better in
  // the end: it showed the country at 38% of the frame but cut the far
  // north (visible only down to lat 25.8 — Panchagarh, Thakurgaon,
  // Nilphamari, Lalmonirhat and north Kurigram/Rangpur off-frame, measured
  // from the tile grid) and the far south (below lat 21.2). So on wide
  // screens the map now runs at zoom 7.5 (zoomSnap 0.5) in a taller 600px
  // frame, measured: Bangladesh 54% of the frame, Feni 41x71px, visible
  // lat 26.0–21.8 — Rangpur fully visible, the far south stays pannable
  // via maxBounds. Centre lng is the middle of maxBounds (90.35): the view
  // is wider than maxBounds at this zoom, so Leaflet clamps the centre
  // there anyway. On narrow screens fitBounds keeps the whole country
  // visible, measured 84% of the frame at 390px with the true country
  // bounds and tighter padding. maxBounds stops the user panning away from
  // Bangladesh either way.
  const wide = typeof window !== 'undefined' && window.innerWidth >= 768;
  const frameHeight = height ?? (wide ? 600 : 460);

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 shadow-sm">
      <MapContainer
        {...(wide
          ? { center: [23.9, 90.35] as [number, number], zoom: 7.5 }
          : {
              bounds: [
                [20.75, 88.01],
                [26.63, 92.68],
              ] as [[number, number], [number, number]],
              boundsOptions: { padding: [8, 8] },
            })}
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
