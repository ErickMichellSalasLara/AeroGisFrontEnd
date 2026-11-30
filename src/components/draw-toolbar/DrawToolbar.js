/**
 * Barra de herramientas de dibujo (seleccionar, waypoint, ruta, geocerca, marcador) + importar/exportar GeoJSON.
 * Cambiar de herramienta emite 'mode:request'; el mapa confirma con 'mode:changed' y interpreta los clics según el modo.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { exportGeoJSON, importGeoJSON } from '../../js/services/geojsonIO.js';

// Herramientas disponibles: id del modo, etiqueta e icono.
const TOOLS = [
  { mode: 'select', label: 'Seleccionar / mover', icon: 'cursor', hint: 'Arrastra waypoints y marcadores para moverlos. Clic para ver detalles.' },
  { mode: 'waypoint', label: 'Waypoint', icon: 'waypoint', hint: 'Haz clic en el mapa para añadir un waypoint. Esc para salir.' },
  { mode: 'route', label: 'Ruta', icon: 'route', hint: 'Haz clic en el mapa o en waypoints existentes, en orden. Enter o "Finalizar" para crear la ruta.' },
  { mode: 'geofence', label: 'Geocerca', icon: 'geofence', hint: 'Clic para fijar el centro y otro clic para definir el radio.' },
  { mode: 'marker', label: 'Marcador', icon: 'pin', hint: 'Haz clic en el mapa para colocar un marcador de interés.' },
];

/** Barra flotante superior: modos de dibujo + importar/exportar GeoJSON. */
// Dibuja la barra, el botón "Terminar ruta" y las acciones de archivo.
export class DrawToolbar {
  constructor(root) {
    loadCSS(new URL('./DrawToolbar.css', import.meta.url));
    this.root = root;
    this.mode = 'select';
    root.className = 'draw-toolbar';
    root.innerHTML = '';
    this.bar = html('<div class="dt-bar" role="toolbar" aria-label="Herramientas de dibujo"></div>');
    TOOLS.forEach((t) => {
      const b = html(`<button class="dt-btn" data-mode="${t.mode}" title="${t.label}" aria-label="${t.label}">${icon(t.icon, 16)}<span>${t.label}</span></button>`);
      b.addEventListener('click', () => bus.emit('mode:request', { mode: this.mode === t.mode && t.mode !== 'select' ? 'select' : t.mode }));
      this.bar.appendChild(b);
    });
    this.bar.appendChild(html('<span class="dt-sep"></span>'));

    const imp = html(`<button class="dt-btn" title="Importar GeoJSON" aria-label="Importar GeoJSON">${icon('upload', 16)}<span>Importar</span></button>`);
    const exp = html(`<button class="dt-btn" title="Exportar GeoJSON" aria-label="Exportar GeoJSON">${icon('download', 16)}<span>Exportar</span></button>`);
    this.file = html('<input type="file" accept=".geojson,.json,application/geo+json,application/json" hidden />');
    imp.addEventListener('click', () => this.file.click());
    this.file.addEventListener('change', async () => {
      const f = this.file.files[0];
      this.file.value = '';
      if (f) await importGeoJSON(f);
    });
    exp.addEventListener('click', exportGeoJSON);
    this.bar.append(imp, exp, this.file);

    this.status = html('<div class="dt-status hidden"><span data-text></span><button class="btn btn--primary dt-finish hidden">Finalizar ruta</button><button class="btn dt-cancel">Cancelar</button></div>');
    root.append(this.bar, this.status);
    this.status.querySelector('.dt-finish').addEventListener('click', () => bus.emit('route:finish'));
    this.status.querySelector('.dt-cancel').addEventListener('click', () => bus.emit('mode:request', { mode: 'select' }));

    bus.on('mode:changed', ({ mode }) => { this.mode = mode; this.paint(); });
    bus.on('draft:change', ({ count }) => {
      this.status.querySelector('.dt-finish').classList.toggle('hidden', !(this.mode === 'route' && count >= 2));
      if (this.mode === 'route') this.status.querySelector('[data-text]').textContent = count ? `Ruta en construcción: ${count} waypoint${count === 1 ? '' : 's'}.` : TOOLS.find((t) => t.mode === 'route').hint;
    });
    this.paint();
  }

  // Resalta la herramienta activa y muestra u oculta el botón de terminar ruta.
  paint() {
    this.bar.querySelectorAll('.dt-btn[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === this.mode));
    const tool = TOOLS.find((t) => t.mode === this.mode);
    const drawing = this.mode !== 'select';
    this.status.classList.toggle('hidden', !drawing);
    this.status.querySelector('[data-text]').textContent = tool.hint;
    this.status.querySelector('.dt-finish').classList.add('hidden');
  }
}
