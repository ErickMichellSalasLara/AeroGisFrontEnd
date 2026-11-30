/**
 * Panel lateral izquierdo (colapsable). Solo es el contenedor: crea LayerManager, WeatherPanel y WaypointsList.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { LayerManager } from '../layer-manager/LayerManager.js';
import { WeatherPanel } from '../weather-panel/WeatherPanel.js';
import { WaypointsList } from '../waypoints-list/WaypointsList.js';

/** Contenedor lateral colapsable: gestor de capas + meteorología + elementos del proyecto. */
// Monta las tres secciones del panel y el botón de colapsar.
export class Sidebar {
  constructor(root) {
    loadCSS(new URL('./Sidebar.css', import.meta.url));
    this.root = root;
    this.collapsed = false;
    root.className = 'sidebar';
    root.innerHTML = '';
    this.rail = html(`<button class="sidebar__rail" aria-label="Mostrar panel de capas" title="Mostrar panel">${icon('sidebar', 14)}</button>`);
    this.content = html('<div class="sidebar__content"></div>');
    root.append(this.rail, this.content);

    const slotLayers = html('<div></div>');
    const slotWeather = html('<div></div>');
    const slotList = html('<div></div>');
    this.content.append(slotLayers, slotWeather, slotList);

    this.layers = new LayerManager(slotLayers);
    this.weather = new WeatherPanel(slotWeather);
    this.list = new WaypointsList(slotList);

    this.rail.addEventListener('click', () => this.toggle());
    bus.on('sidebar:toggle', () => this.toggle());
  }

  // Colapsa o expande el panel y avisa al mapa para que recalcule su tamaño.
  toggle() {
    this.collapsed = !this.collapsed;
    this.root.classList.toggle('is-collapsed', this.collapsed);
    setTimeout(() => bus.emit('sidebar:toggled', { collapsed: this.collapsed }), 230);
  }
}
