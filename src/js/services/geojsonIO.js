/**
 * Exportar e importar el proyecto como archivo GeoJSON (estándar RFC 7946). Es el formato de intercambio con otros sistemas y algoritmos.
 */
import { store } from '../core/store.js';
import { bus } from '../core/EventBus.js';

// Descarga todo el proyecto como aero-gis-AAAA-MM-DD.geojson (el formato lo genera store.toGeoJSON).
export function exportGeoJSON() {
  const blob = new Blob([JSON.stringify(store.toGeoJSON(), null, 2)], { type: 'application/geo+json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `aero-gis-${new Date().toISOString().slice(0, 10)}.geojson`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  bus.emit('toast', { message: 'GeoJSON exportado', type: 'success' });
}

/** Lee un archivo .geojson/.json y lo agrega al proyecto (replace=false). */
// Lee un archivo .geojson/.json y lo AGREGA al proyecto (con replace=true lo reemplaza). Los errores se muestran como aviso.
export async function importGeoJSON(file, { replace = false } = {}) {
  try {
    const text = await file.text();
    let gj;
    try { gj = JSON.parse(text); } catch { throw new Error('El archivo no contiene JSON válido.'); }
    const c = store.importGeoJSON(gj, { replace });
    bus.emit('toast', {
      message: `Importado: ${c.waypoint} waypoints, ${c.route} rutas, ${c.geofence} geocercas, ${c.marker} marcadores`,
      type: 'success',
    });
    bus.emit('map:fitAll');
  } catch (err) {
    bus.emit('toast', { message: err.message, type: 'error' });
  }
}
