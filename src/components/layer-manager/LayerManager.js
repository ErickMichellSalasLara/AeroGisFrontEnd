/**
 * Gestor de capas: filas con casilla de visibilidad y control de opacidad por capa.
 * El estado vive en js/core/layerState.js; al cambiar se emite 'layers:change' y el mapa reacciona.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { layerState, setLayer } from '../../js/core/layerState.js';

// Capas de elementos que se listan en el gestor (id interno + etiqueta).
export const LAYER_ROWS = [
  { id: 'waypoints', label: 'Waypoints (Puntos de Navegación)' },
  { id: 'routes', label: 'Rutas (Líneas de Navegación)' },
  { id: 'geofences', label: 'Geocercas (Zonas Delimitadas)' },
  { id: 'zones', label: 'Zonas Aéreas (CTR, militares, seguridad)' },
  { id: 'markers', label: 'Marcadores Geográficos (Pines de Interés)' },
];

/** Fila reutilizable: checkbox + slider de opacidad (también usada por WeatherPanel). */
// Fila reutilizable (casilla + slider de opacidad) también usada por WeatherPanel para la imagen satelital.
export function layerRow(id, label) {
  const st = layerState[id];
  const pct = Math.round(st.opacity * 100);
  const el = html(`
    <div class="layer-row" data-layer="${id}">
      <label class="check"><input type="checkbox" ${st.visible ? 'checked' : ''} /><span>${label}</span></label>
      <div class="layer-row__slider">
        <input class="slider" type="range" min="0" max="100" value="${pct}" aria-label="Opacidad ${label}" />
        <span class="layer-row__pct">${pct}%</span>
      </div>
    </div>`);
  const cb = el.querySelector('input[type=checkbox]');
  const range = el.querySelector('.slider');
  const out = el.querySelector('.layer-row__pct');
  const paint = () => { range.style.setProperty('--fill', `${range.value}%`); out.textContent = `${range.value}%`; };
  paint();
  cb.addEventListener('change', () => setLayer(id, { visible: cb.checked }));
  range.addEventListener('input', () => { paint(); setLayer(id, { opacity: range.value / 100 }); });
  // sincroniza cambios hechos desde fuera (p. ej. auto-activar marcadores)
  bus.on('layers:change', (p) => {
    if (p.id !== id) return;
    cb.checked = p.visible;
    if (Math.round(p.opacity * 100) !== +range.value) { range.value = Math.round(p.opacity * 100); paint(); }
  });
  return el;
}

// Pinta una fila por cada capa de LAYER_ROWS.
export class LayerManager {
  constructor(root) {
    loadCSS(new URL('./LayerManager.css', import.meta.url));
    root.className = 'sidebar-section';
    root.innerHTML = '';
    const title = html(`<div class="sidebar-section__title">${icon('sliders', 14)}<span>Gestor de Capas</span><span class="spacer"></span><button aria-label="Ocultar panel" title="Ocultar panel">${icon('sidebar', 14)}</button></div>`);
    title.querySelector('button').addEventListener('click', () => bus.emit('sidebar:toggle'));
    root.appendChild(title);
    LAYER_ROWS.forEach((r) => root.appendChild(layerRow(r.id, r.label)));
  }
}
