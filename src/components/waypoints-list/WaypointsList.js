/**
 * Listas del panel lateral: waypoints, rutas, geocercas y marcadores. Clic = seleccionar y centrar el mapa; se actualiza con cada 'store:change'.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { store } from '../../js/core/store.js';
import { fmtAlt } from '../../js/core/units.js';

// Secciones mostradas: tipo de entidad del store + título + icono.
const SECTIONS = [
  { kind: 'waypoint', title: 'Waypoints', icon: 'waypoint' },
  { kind: 'route', title: 'Rutas', icon: 'route' },
  { kind: 'geofence', title: 'Geocercas', icon: 'geofence' },
  { kind: 'marker', title: 'Marcadores', icon: 'pin' },
];

/** Lista navegable de los elementos del proyecto (clic = seleccionar + centrar). */
// Se suscribe a los cambios del store y a las unidades para repintar.
export class WaypointsList {
  constructor(root) {
    loadCSS(new URL('./WaypointsList.css', import.meta.url));
    this.root = root;
    this.open = new Set(['waypoint', 'route']);
    root.className = 'sidebar-section';
    this.render();
    bus.on('store:change', () => this.render());
    bus.on('units:change', () => this.render());
  }

  // Devuelve el punto [lat,lng] al que centrar el mapa para cada tipo de entidad.
  centerOf(kind, it) {
    if (kind === 'route') { const s = store.routeStats(it); return s.mid ? { lat: s.mid.lat, lng: s.mid.lng } : null; }
    if (kind === 'geofence' && it.shape === 'polygon') return { lat: it.latlngs[0][0], lng: it.latlngs[0][1] };
    return { lat: it.lat, lng: it.lng };
  }

  // Texto secundario de cada elemento (altitud, distancia, radio...) respetando la unidad elegida.
  meta(kind, it) {
    if (kind === 'waypoint') return `${fmtAlt(it.altFt)} ${it.altMode === 'agl' ? 'AGL' : 'MSL'}`;
    if (kind === 'route') return `${store.routeStats(it).distanceKm.toFixed(1)} km`;
    if (kind === 'geofence') return it.shape === 'circle' ? `r ${(it.radius / 1000).toFixed(1)} km` : 'polígono';
    return '';
  }

  // Repinta todas las secciones.
  render() {
    this.root.innerHTML = '';
    this.root.appendChild(html(`<div class="sidebar-section__title">${icon('list', 14)}<span>Elementos del Proyecto</span></div>`));
    SECTIONS.forEach((s) => {
      const items = store.list(s.kind);
      const open = this.open.has(s.kind);
      const head = html(`<button class="wl-head ${open ? 'is-open' : ''}">${icon('chevron', 12)}<span>${s.title}</span><em>${items.length}</em></button>`);
      head.addEventListener('click', () => { open ? this.open.delete(s.kind) : this.open.add(s.kind); this.render(); });
      this.root.appendChild(head);
      if (!open) return;
      if (!items.length) this.root.appendChild(html('<p class="wl-empty">Sin elementos</p>'));
      items.forEach((it) => {
        const row = html(`<button class="wl-item">${icon(s.icon, 13)}<span class="wl-item__name">${esc(it.name)}</span><span class="wl-item__meta">${esc(this.meta(s.kind, it))}</span></button>`);
        row.addEventListener('click', () => {
          const c = this.centerOf(s.kind, it);
          if (c) bus.emit('map:flyTo', { ...c, zoom: s.kind === 'route' ? 10 : 12 });
          bus.emit('select', { type: s.kind, id: it.id });
        });
        this.root.appendChild(row);
      });
    });
  }
}
