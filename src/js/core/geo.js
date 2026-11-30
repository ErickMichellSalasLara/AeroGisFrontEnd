/**
 * Funciones geográficas puras (sin DOM ni estado): distancias, muestreo de rutas, intersecciones y formato.
 * Convención: las coordenadas son pares [lat, lng] (como Leaflet). GeoJSON usa [lng, lat]; la conversión se hace en el store.
 *
 * >>> Punto de extensión para algoritmos: aquí viven los cálculos geométricos reutilizables. <<<
 */
// Radio medio de la Tierra en km (usado por la fórmula de haversine).
const R_KM = 6371.0088;
export const toRad = (d) => (d * Math.PI) / 180;
// Metros a pies.
export const mToFt = (m) => m * 3.28084;

/** Distancia haversine en km entre [lat,lng] */
// Distancia sobre la esfera terrestre entre dos puntos [lat,lng], en km (fórmula de haversine).
export function haversineKm(a, b) {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

// Longitud total de una polilínea (suma de tramos), en km.
export function pathDistanceKm(latlngs) {
  let t = 0;
  for (let i = 1; i < latlngs.length; i++) t += haversineKm(latlngs[i - 1], latlngs[i]);
  return t;
}

// Distancia acumulada en cada vértice: [0, d1, d1+d2, ...] en km. Sirve para ubicar los waypoints en el eje X del perfil.
export function cumulativeKm(latlngs) {
  const out = [0];
  for (let i = 1; i < latlngs.length; i++) out.push(out[i - 1] + haversineKm(latlngs[i - 1], latlngs[i]));
  return out;
}

/** n puntos equiespaciados (por distancia) sobre una polilínea -> [{lat,lng,dist}] */
// Toma n puntos equiespaciados (por distancia) a lo largo de una polilínea -> [{lat, lng, dist}].
// Se usa para consultar la elevación del terreno bajo la ruta.
export function samplePath(latlngs, n = 30) {
  if (latlngs.length === 0) return [];
  if (latlngs.length === 1) return [{ lat: latlngs[0][0], lng: latlngs[0][1], dist: 0 }];
  const cum = cumulativeKm(latlngs);
  const total = cum[cum.length - 1];
  const out = [];
  let seg = 1;
  for (let i = 0; i < n; i++) {
    const target = (total * i) / (n - 1);
    while (seg < cum.length - 1 && cum[seg] < target) seg++;
    const span = cum[seg] - cum[seg - 1] || 1;
    const t = Math.min(1, Math.max(0, (target - cum[seg - 1]) / span));
    const a = latlngs[seg - 1];
    const b = latlngs[seg];
    out.push({ lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, dist: target });
  }
  return out;
}

// Convierte grados (0-360) a punto cardinal de 8 vientos: 0 -> N, 90 -> E, 315 -> NW.
export function compass(deg) {
  const d = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return d[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

// Formato legible de coordenadas: 21.8824° N / 102.2961° W.
export const fmtLat = (v) => `${v.toFixed(4)}° ${v >= 0 ? 'N' : 'S'}`;
export const fmtLng = (v) => `${v.toFixed(4)}° ${v >= 0 ? 'E' : 'W'}`;

/** Proyección local plana (metros) alrededor de un centro */
// Proyección plana local (metros) alrededor del punto c. Válida para distancias cortas (decenas de km).
function toXY(p, c) {
  return [(p[1] - c[1]) * Math.cos(toRad(c[0])) * 111320, (p[0] - c[0]) * 110540];
}

/** ¿El segmento a-b (latlng) toca el círculo (centro latlng, radio m)? */
// ¿El segmento a-b toca el círculo (centro y radio en metros)? Se calcula la distancia del centro al segmento más cercano.
export function segmentHitsCircle(a, b, center, radiusM) {
  const [ax, ay] = toXY(a, center);
  const [bx, by] = toXY(b, center);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -(ax * dx + ay * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return Math.hypot(px, py) <= radiusM;
}

/** Punto [lat,lng] dentro de polígono (array de [lat,lng]) */
// Punto dentro de polígono (algoritmo de trazado de rayos). poly = [[lat,lng], ...].
export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    const hit = yi > pt[0] !== yj > pt[0] && pt[1] < ((xj - xi) * (pt[0] - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/**
 * Interpreta "21.88, -102.29", "21.88 -102.29" o "21.88 N 102.29 W".
 * Devuelve {lat,lng} o null.
 */
// Interpreta texto de coordenadas escrito por el usuario: "21.88, -102.29", "21.88 -102.29" o "21.88 N 102.29 W".
// Devuelve {lat, lng} o null si no es válido o está fuera de rango.
export function parseCoordinates(text) {
  const m = String(text).match(/^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NSns])?\s*[\s,;]+\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EWOewo])?\s*$/);
  if (!m) return null;
  let lat = parseFloat(m[1]);
  let lng = parseFloat(m[3]);
  if (m[2] && /s/i.test(m[2])) lat = -Math.abs(lat);
  if (m[4] && /[wo]/i.test(m[4])) lng = -Math.abs(lng);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
