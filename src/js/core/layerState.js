/**
 * Estado de las capas del Gestor de Capas (visible / opacidad). Lo comparten el panel lateral (lo modifica) y el mapa (lo lee).
 * Para agregar una capa nueva: añadirla a layerState, crear su fila en LayerManager/WeatherPanel y manejarla en Map.js.
 */
import { bus } from './EventBus.js';

/** Estado de capas visibles/opacidad (fuente única para sidebar y mapa). */
// opacity va de 0 a 1. Las geocercas empiezan en 0.15 (15%) como en el diseño.
export const layerState = {
  waypoints: { visible: true, opacity: 1 },
  routes: { visible: true, opacity: 1 },
  geofences: { visible: true, opacity: 0.15 },
  zones: { visible: true, opacity: 0.2 }, // zonas aéreas de la base de datos (CTR, militares, seguridad)
  markers: { visible: false, opacity: 1 },
  satellite: { visible: false, opacity: 0.7 },
};

// Cambia una capa y avisa por el bus ('layers:change'). Ej.: setLayer('markers', { visible: true })
export function setLayer(id, patch) {
  Object.assign(layerState[id], patch);
  bus.emit('layers:change', { id, ...layerState[id] });
}
