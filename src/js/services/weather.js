/**
 * Servicio de clima — Open-Meteo (gratuito, sin API key). Viento en nudos (kt).
 *
 * Usos actuales: la tarjeta de waypoint/ruta (texto "Viento 14kt NW") y la ventana horaria del perfil de elevación.
 * >>> Punto de integración: para usar otra fuente meteorológica (modelo propio, SMN/CONAGUA, METAR/TAF) basta con
 *     reemplazar fetchPoint y fetchHourly manteniendo la misma forma de la respuesta. <<<
 *
 * NOTA: CATEGORIES, classify y fetchGrid pertenecen a los iconos de clima del mapa que se retiraron de la interfaz;
 * hoy no se muestran, pero se dejaron por si se reutilizan.
 */
import { compass } from '../core/geo.js';

// Categorías de condición meteorológica (leyenda de iconos). Actualmente sin uso en la interfaz.
export const CATEGORIES = [
  { id: 'soleado', label: 'Soleado', icon: '☀️' },
  { id: 'muy-nublado', label: 'Muy Nublado', icon: '⛅' },
  { id: 'nublado', label: 'Nublado', icon: '☁️' },
  { id: 'sol-lluvia', label: 'Sol y Lluvia', icon: '🌦️' },
  { id: 'tormenta', label: 'Tormenta', icon: '⛈️' },
  { id: 'lluvia', label: 'Lluvia', icon: '🌧️' },
  { id: 'nevado', label: 'Nevado', icon: '🌨️' },
  { id: 'muy-nevado', label: 'Muy Nevado', icon: '❄️' },
  { id: 'huracan', label: 'Huracán', icon: '🌀' },
  { id: 'viento', label: 'Viento', icon: '💨' },
  { id: 'niebla', label: 'Niebla', icon: '🌫️' },
];
// Acceso rápido a una categoría por su id.
const byId = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/** Clasifica un código WMO + viento (kt) en una categoría de la leyenda */
// Traduce el código WMO de Open-Meteo y el viento (kt) a una de las categorías de arriba.
// Prioridad: huracán > tormenta > niebla > nieve > lluvia > viento > nublado > soleado.
export function classify(code, windKt) {
  if (windKt >= 64) return byId.huracan;
  if ([95, 96, 99].includes(code)) return byId.tormenta;
  if ([45, 48].includes(code)) return byId.niebla;
  if ([75, 77, 86].includes(code)) return byId['muy-nevado'];
  if ([71, 73, 85].includes(code)) return byId.nevado;
  if ([80, 81, 82].includes(code)) return byId['sol-lluvia'];
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67].includes(code)) return byId.lluvia;
  if (windKt >= 15) return byId.viento;
  if (code === 3) return byId.nublado;
  if (code === 2) return byId['muy-nublado'];
  return byId.soleado;
}

// Caché en memoria de consultas puntuales (por coordenada redondeada a 2 decimales ≈ 1 km) durante 10 minutos,
// para no repetir la misma petición cada vez que se repinta una tarjeta.
const cache = new Map();
const TTL = 10 * 60 * 1000;
// Endpoint de pronóstico de Open-Meteo.
const BASE = 'https://api.open-meteo.com/v1/forecast';

// Normaliza la respuesta de Open-Meteo a { windKt, dir, dirDeg, code, temp, cat, text }.
function shape(cur) {
  const windKt = Math.round(cur.wind_speed_10m);
  const dir = compass(cur.wind_direction_10m);
  return { windKt, dir, dirDeg: cur.wind_direction_10m, code: cur.weather_code, temp: cur.temperature_2m, cat: classify(cur.weather_code, windKt), text: `Viento ${windKt}kt ${dir}` };
}

// GET que devuelve JSON o lanza Error si la respuesta no es 2xx.
async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Condiciones actuales en un punto. Devuelve { windKt, dir, text: "Viento 14kt NW", ... }.
export async function fetchPoint(lat, lng) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  const j = await getJSON(`${BASE}?latitude=${lat}&longitude=${lng}&current=weather_code,wind_speed_10m,wind_direction_10m,temperature_2m&wind_speed_unit=kn&timezone=GMT`);
  const v = shape(j.current);
  cache.set(key, { t: Date.now(), v });
  return v;
}

/** points: [{lat,lng}] -> [shape] (mismo orden) */
// Condiciones actuales en varios puntos con UNA petición: points = [{lat,lng}] -> arreglo en el mismo orden. (Sin uso actual.)
export async function fetchGrid(points) {
  const j = await getJSON(`${BASE}?latitude=${points.map((p) => p.lat.toFixed(3)).join(',')}&longitude=${points.map((p) => p.lng.toFixed(3)).join(',')}&current=weather_code,wind_speed_10m,wind_direction_10m,temperature_2m&wind_speed_unit=kn&timezone=GMT`);
  const arr = Array.isArray(j) ? j : [j];
  return arr.map((r) => shape(r.current));
}

/** Viento horario (24 h desde la hora actual, GMT) */
// Viento horario de las próximas 24 h (hora GMT/Zulu) en un punto: { times, kt, dir }. Lo usa el slider del perfil.
export async function fetchHourly(lat, lng) {
  const j = await getJSON(`${BASE}?latitude=${lat}&longitude=${lng}&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&forecast_hours=24&timezone=GMT`);
  return {
    times: j.hourly.time,
    kt: j.hourly.wind_speed_10m.map(Math.round),
    dir: j.hourly.wind_direction_10m.map(compass),
  };
}
