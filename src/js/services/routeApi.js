  /**
 * SERVICIO: análisis de ruta contra el backend (fetch simulado)
 * Ubicación sugerida: src/js/services/routeApi.js
 *
 * Flujo:  ruta del store -> payload GeoJSON -> POST al backend -> GeoJSON de respuesta -> bus 'analysis:result' -> Map.js lo dibuja
 *
 * Por defecto usa el backend real. Con ?mock=1 en la URL usa la respuesta simulada (sin backend).
 * Convención: el GeoJSON usa [lng, lat]; el resto del front usa [lat, lng].
 */
import { bus } from '../core/EventBus.js';
import { store } from '../core/store.js';
import { pathDistanceKm } from '../core/geo.js';

export const API_CONFIG = {
  BASE_URL: 'http://localhost:8000/api', // backend local (carpeta backend/, npm run dev)
  // Backend real por defecto. Para probar SIN backend abre la app con ?mock=1 (p. ej. http://localhost:3000/?mock=1)
  USE_MOCK: typeof location !== 'undefined' && new URLSearchParams(location.search).has('mock'),
  TIMEOUT_MS: 10000,
};

/** Convierte una ruta del store en un FeatureCollection GeoJSON (LineString + un Point por waypoint). */
export function buildRoutePayload(route) {
  const s = store.routeStats(route); // { pts (waypoints en orden), latlngs, distanceKm, ... }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: s.latlngs.map(([lat, lng]) => [lng, lat]) },
        properties: { kind: 'route', name: route.name },
      },
      ...s.pts.map((w, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [w.lng, w.lat] },
        properties: {
          kind: 'waypoint', order: i + 1, name: w.name,
          altMode: w.altMode, altFt: w.altFt, altMslFt: store.mslFt(w), // alturas siempre en pies
        },
      })),
    ],
  };
}

/** Respuesta simulada del backend: devuelve la misma línea + distancia y tiempo estimado (450 kt). */
async function mockFetch(_url, opts) {
  await new Promise((r) => setTimeout(r, 700)); // latencia falsa
  const body = JSON.parse(opts.body);
  const line = body.features.find((f) => f.properties.kind === 'route');
  const latlngs = line.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const km = pathDistanceKm(latlngs);
  const data = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: line.geometry,
      properties: {
        kind: 'analyzed_route',
        distanceKm: +km.toFixed(2),
        estimatedMinutes: Math.round((km / (450 * 1.852)) * 60),
        conflicts: [], // el backend real devolvería aquí las geocercas que cruza
      },
    }],
  };
  return { ok: true, status: 200, json: async () => data };
}

/** Envía la ruta al backend y emite 'analysis:result' con el GeoJSON recibido. Devuelve el GeoJSON o null si falla. */
export async function analyzeRoute(route) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_CONFIG.TIMEOUT_MS);
  try {
    bus.emit('toast', { message: 'Analizando ruta…', type: 'info', duration: 1500 });
    const doFetch = API_CONFIG.USE_MOCK ? mockFetch : fetch;
    const res = await doFetch(`${API_CONFIG.BASE_URL}/routes/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildRoutePayload(route)),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const geojson = await res.json();
    bus.emit('analysis:result', { routeId: route.id, geojson });
    return geojson;
  } catch (err) {
    const msg = err.name === 'AbortError'
      ? 'El servidor tardó demasiado en responder.'
      : err instanceof TypeError
        ? 'No se pudo conectar con el backend. ¿Está corriendo en localhost:8000? Revisa también CORS_ORIGINS.'
        : `No se pudo analizar la ruta (${err.message}).`;
    bus.emit('toast', { message: msg, type: 'error' });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
