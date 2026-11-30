/**
 * Servicio de elevación del terreno — Open-Meteo Elevation (modelo digital de elevación, sin API key).
 * >>> Punto de integración: para usar un DEM propio (INEGI CEM, SRTM local, etc.) reemplaza esta función
 *     manteniendo la firma: recibe [{lat,lng}] y devuelve las elevaciones en PIES en el mismo orden. <<<
 */
import { mToFt } from '../core/geo.js';

/** points: [{lat,lng}] (máx. 100) -> elevaciones en pies */
// points: [{lat,lng}] (máximo 100 por petición) -> elevaciones sobre el nivel del mar en pies.
export async function fetchElevationsFt(points) {
  const lat = points.map((p) => p.lat.toFixed(4)).join(',');
  const lng = points.map((p) => p.lng.toFixed(4)).join(',');
  const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j.elevation)) throw new Error('Respuesta de elevación inválida');
  return j.elevation.map((m) => Math.round(mToFt(m)));
}
