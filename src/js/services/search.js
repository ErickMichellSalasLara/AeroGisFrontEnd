/**
 * Resolución del texto de la barra de búsqueda a una coordenada.
 * Orden de intentos: 1) coordenadas escritas  2) nombre de waypoint del proyecto  3) código ICAO  4) nombre de lugar (Nominatim).
 */
import { parseCoordinates } from '../core/geo.js';
import { store } from '../core/store.js';

/** Tabla local reducida de aeródromos (ICAO). Para otros se usa búsqueda por nombre (Nominatim). */
// Tabla local reducida de aeródromos (ICAO). Para ampliarla, agrega entradas aquí o conecta una BD de aeródromos.
const ICAO = {
  MMAS: { lat: 21.7056, lng: -102.3178, label: 'Aguascalientes (MMAS)' },
  MMMX: { lat: 19.4363, lng: -99.0721, label: 'Ciudad de México (MMMX)' },
  MMGL: { lat: 20.5218, lng: -103.3111, label: 'Guadalajara (MMGL)' },
  MMMY: { lat: 25.7785, lng: -100.1069, label: 'Monterrey (MMMY)' },
  MMLO: { lat: 20.9935, lng: -101.4808, label: 'Del Bajío, León (MMLO)' },
  MMQT: { lat: 20.6173, lng: -100.1856, label: 'Querétaro (MMQT)' },
  MMZC: { lat: 22.8971, lng: -102.6869, label: 'Zacatecas (MMZC)' },
  MMUN: { lat: 21.0365, lng: -86.8771, label: 'Cancún (MMUN)' },
  MMTJ: { lat: 32.5411, lng: -116.97, label: 'Tijuana (MMTJ)' },
  MMSL: { lat: 23.1519, lng: -109.7215, label: 'Los Cabos (MMSL)' },
};

/** Resuelve texto de búsqueda -> {lat,lng,label,zoom} o lanza Error */
// Devuelve { lat, lng, label, zoom, ref? } o lanza Error con un mensaje listo para mostrar al usuario.
export async function resolveQuery(query) {
  const q = query.trim();
  if (!q) throw new Error('Escribe una coordenada, waypoint o código ICAO.');

  // 1) ¿Son coordenadas? ("21.88, -102.29")
  const c = parseCoordinates(q);
  if (c) return { ...c, label: `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`, zoom: 12 };

  // 2) ¿Es el nombre de un waypoint del proyecto? (ref permite seleccionarlo además de centrar el mapa)
  const wp = store.findWaypointByName(q);
  if (wp) return { lat: wp.lat, lng: wp.lng, label: wp.name, zoom: 13, ref: { type: 'waypoint', id: wp.id } };

  // 3) ¿Es un código ICAO de la tabla local?
  const ic = ICAO[q.toUpperCase()];
  if (ic) return { ...ic, zoom: 12 };

  // 4) Búsqueda por nombre de lugar con Nominatim (OpenStreetMap). Uso moderado: sus políticas limitan la frecuencia de peticiones.
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error('El servicio de búsqueda no respondió.');
  const arr = await res.json();
  if (!arr.length) throw new Error(`Sin resultados para "${q}".`);
  return { lat: +arr[0].lat, lng: +arr[0].lon, label: arr[0].display_name.split(',').slice(0, 2).join(','), zoom: 11 };
}
