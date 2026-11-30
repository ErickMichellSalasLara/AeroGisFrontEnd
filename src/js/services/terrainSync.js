/**
 * Sincroniza la elevación del terreno de cada waypoint (terrainFt).
 * Es lo que permite calcular la altitud sobre el nivel del mar de un waypoint AGL (terreno + altura).
 * Se ejecuta al iniciar y cada vez que cambia el proyecto; solo consulta los waypoints nuevos o movidos.
 */
import { bus } from '../core/EventBus.js';
import { store } from '../core/store.js';
import { fetchElevationsFt } from './elevation.js';

// Llave de posición del waypoint. Si cambia (se movió), su terreno guardado ya no es válido y se vuelve a consultar.
const keyOf = (w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`;
// Control de concurrencia: busy = hay una consulta en curso; again = llegó otro cambio mientras tanto, repetir al terminar.
let busy = false;
let again = false;
let warned = false;

/** Mantiene `terrainFt` de cada waypoint actualizado (al crearlo o moverlo). */
// Consulta la elevación de los waypoints desactualizados (en bloques de 100) y la guarda con store.setTerrain.
async function sync() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    do {
      again = false;
      // stale = waypoints sin terreno calculado para su posición actual.
      const stale = store.list('waypoint').filter((w) => w.terrainKey !== keyOf(w));
      if (!stale.length) break;
      for (let i = 0; i < stale.length; i += 100) {
        const chunk = stale.slice(i, i + 100);
        const keys = chunk.map(keyOf);
        // Si un waypoint se movió durante la consulta, se descarta su resultado y se reintenta en la siguiente vuelta.
        const elev = await fetchElevationsFt(chunk.map((w) => ({ lat: w.lat, lng: w.lng })));
        store.setTerrain(chunk.map((w, j) => ({ id: w.id, ft: elev[j], key: keys[j] })).filter((r, j) => {
          const cur = store.get('waypoint', r.id);
          return cur && keyOf(cur) === keys[j];
        }));
      }
    } while (again);
  } catch {
    if (!warned) {
      warned = true;
      bus.emit('toast', { message: 'No se pudo obtener la elevación del terreno; las alturas sobre el suelo se calcularán al recuperar conexión.', type: 'warning', duration: 6000 });
    }
  } finally {
    busy = false;
  }
}

// Se llama una vez desde main.js. Ignora los cambios de tipo 'terrain' para no entrar en un ciclo infinito.
export function startTerrainSync() {
  bus.on('store:change', (c) => { if (c.action !== 'terrain') sync(); });
  sync();
}
