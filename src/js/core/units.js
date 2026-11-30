/**
 * Unidad de visualización de alturas: metros (m) o pies (ft). Se elige con el switch de la barra superior.
 *
 * REGLA IMPORTANTE: todo el sistema GUARDA y CALCULA en PIES (altFt, terrainFt...). Solo al MOSTRAR o al leer lo que
 * escribe el usuario se convierte. Así los algoritmos y la base de datos siempre trabajan con una sola unidad.
 */
import { bus } from './EventBus.js';

// Clave de localStorage donde se recuerda la unidad elegida.
const KEY = 'aerogis.units';
// Pies por metro.
const FT_PER_M = 3.28084;

/** Unidad de visualización de alturas/altitudes: 'm' (por defecto) o 'ft'. Internamente todo se guarda en pies. */
// Unidad activa. Por defecto metros ('m').
export const units = {
  system: (() => {
    try { return localStorage.getItem(KEY) === 'ft' ? 'ft' : 'm'; } catch { return 'm'; }
  })(),
};

// Cambia la unidad, la recuerda y avisa por el bus ('units:change') para que todo se vuelva a pintar.
export function setUnit(system) {
  if (system !== 'ft' && system !== 'm') return;
  units.system = system;
  try { localStorage.setItem(KEY, system); } catch { /* sin almacenamiento */ }
  bus.emit('units:change', { unit: system });
}

// Texto de la unidad activa: 'm' o 'ft'.
export const unitLabel = () => (units.system === 'm' ? 'm' : 'ft');
// Convierte pies -> unidad activa (para mostrar) y unidad activa -> pies (para guardar lo que escribe el usuario).
export const ftToUnit = (ft) => (units.system === 'm' ? ft / FT_PER_M : ft);
export const unitToFt = (v) => (units.system === 'm' ? v * FT_PER_M : v);

/** "1,560 ft" / "475 m" */
// Da formato a una altura en pies según la unidad activa. Ej.: 1000 -> "305 m" o "1,000 ft".
export function fmtAlt(ft) {
  if (!Number.isFinite(ft)) return '—';
  return `${Math.round(ftToUnit(ft)).toLocaleString('es-MX')} ${unitLabel()}`;
}
