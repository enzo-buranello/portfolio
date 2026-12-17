// Visitor's rough position from their IP: no permission prompt, no cookie, cached for the session.
// Every failure is silent: no position means no distance line and no zone.

import type { Map as MapLibre } from 'maplibre-gl';

export type Visitor = { lat: number; lng: number };

const GEO_URL = 'https://get.geojs.io/v1/ip/geo.json';
const CACHE_KEY = 'visitor:v1';
const TIMEOUT = 2500;

const ZONE_ID = 'visitor-zone';
export const ZONE_KM = 35;
const ZONE_POINTS = 64;
const ZONE_COLOR = '#ff4f1a';
const ZONE_FILL_OPACITY = 0.12;
const ZONE_LINE_OPACITY = 0.6;
const ZONE_LINE_WIDTH = 1.5;
const EARTH_KM = 6371;

const valid = (v: unknown): v is Visitor =>
  !!v && Number.isFinite((v as Visitor).lat) && Number.isFinite((v as Visitor).lng);

/** Resolves to the visitor's rough position, or null. A miss is cached too, so it is tried once per session. */
export async function locateVisitor(signal: AbortSignal): Promise<Visitor | null> {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw !== null) {
      const cached = JSON.parse(raw);
      return valid(cached) ? cached : null;
    }
  } catch {}

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT);
  const abort = () => timeout.abort();
  signal.addEventListener('abort', abort, { once: true });
  let found: Visitor | null = null;
  try {
    const res = await fetch(GEO_URL, { signal: timeout.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.ok) {
      const data = await res.json();
      const v = { lat: Number(data.latitude), lng: Number(data.longitude) };
      found = valid(v) ? v : null;
    }
  } catch {
    // Offline, blocked or too slow: stay silent.
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
  // Only remember a real answer or a real miss, not a navigation away mid-request.
  if (!signal.aborted) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(found));
    } catch {}
  }
  return found;
}

/** A closed ring of points ZONE_KM around the visitor, on the sphere (great-circle destination points). */
function ring(v: Visitor) {
  const rad = Math.PI / 180;
  const lat1 = v.lat * rad;
  const lng1 = v.lng * rad;
  const d = ZONE_KM / EARTH_KM;
  const coords: [number, number][] = [];
  for (let i = 0; i <= ZONE_POINTS; i++) {
    const bearing = (i / ZONE_POINTS) * 2 * Math.PI;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing));
    const lng2 =
      lng1 + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    coords.push([lng2 / rad, lat2 / rad]);
  }
  return coords;
}

/** The visitor's zone: a real-size circle (it scales with the zoom), lightly filled and outlined. */
export function addVisitorZone(map: MapLibre, v: Visitor) {
  if (map.getSource(ZONE_ID)) return;
  map.addSource(ZONE_ID, {
    type: 'geojson',
    data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(v)] } },
  });
  map.addLayer({
    id: `${ZONE_ID}-fill`,
    type: 'fill',
    source: ZONE_ID,
    paint: { 'fill-color': ZONE_COLOR, 'fill-opacity': ZONE_FILL_OPACITY },
  });
  // The one outline on the site: it is what marks the zone's edge.
  map.addLayer({
    id: `${ZONE_ID}-line`,
    type: 'line',
    source: ZONE_ID,
    paint: { 'line-color': ZONE_COLOR, 'line-opacity': ZONE_LINE_OPACITY, 'line-width': ZONE_LINE_WIDTH },
  });
}
