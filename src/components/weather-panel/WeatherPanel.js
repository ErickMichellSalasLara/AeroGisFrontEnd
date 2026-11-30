/**
 * Panel de clima: capa de imagen satelital (NASA GIBS) con selector de producto y control de transparencia.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { SAT_PRODUCTS, satState } from '../../js/services/satellite.js';
import { layerRow } from '../layer-manager/LayerManager.js';

/** Información meteorológica: imagen satelital (GOES) con selector de producto y transparencia. */
// Reutiliza layerRow('satellite') para visibilidad/opacidad; el selector cambia satState.product y emite 'satellite:product'.
export class WeatherPanel {
  constructor(root) {
    loadCSS(new URL('./WeatherPanel.css', import.meta.url));
    root.className = 'sidebar-section';
    root.innerHTML = '';
    root.appendChild(html(`<div class="sidebar-section__title">${icon('sun', 14)}<span>Información Meteorológica</span></div>`));
    root.appendChild(layerRow('satellite', 'Imagen Satelital (GOES)'));

    const sel = html(`<select class="input wx-select" aria-label="Producto satelital">${SAT_PRODUCTS.map((p) => `<option value="${p.id}" ${p.id === satState.product ? 'selected' : ''}>${p.label}</option>`).join('')}</select>`);
    sel.addEventListener('change', () => { satState.product = sel.value; bus.emit('satellite:product', { id: sel.value }); });
    root.appendChild(sel);
    root.appendChild(html('<p class="wx-hint">Activa la capa y ajusta la transparencia con el slider. Muestra la imagen más reciente disponible.</p>'));
  }
}
