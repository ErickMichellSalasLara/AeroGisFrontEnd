/**
 * Panel "Planificar ruta": el usuario elige origen y destino (o una ruta guardada), se calcula con el motor
 * de Python (vía PHP) y el resultado se dibuja en el mapa. Emite 'plan:result' y 'plan:clear' (los escucha Map.js).
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { loadCatalog, planRoute } from '../../js/services/planApi.js';

export class Planner {
  constructor(root) {
    loadCSS(new URL('./Planner.css', import.meta.url));
    this.root = root;
    this.open = false;
    this.catalog = null; // { waypoints, rutas, geocercas } (se carga al abrir por primera vez)
    this.busy = false;
    root.className = 'planner';
    root.innerHTML = '';
    this.btn = html(`<button class="pl-btn" aria-expanded="false">${icon('route', 18)}<span>Planificar ruta</span></button>`);
    this.panel = html('<div class="pl-panel hidden"></div>');
    root.append(this.btn, this.panel);
    this.btn.addEventListener('click', () => this.toggle());
  }

  // Abre/cierra el panel; la primera vez descarga el catálogo de la base de datos.
  async toggle() {
    this.open = !this.open;
    this.panel.classList.toggle('hidden', !this.open);
    this.btn.setAttribute('aria-expanded', String(this.open));
    if (this.open && !this.catalog) await this.load();
  }

  async load() {
    this.panel.innerHTML = '<p class="pl-msg">Cargando waypoints…</p>';
    try {
      this.catalog = await loadCatalog();
      this.paintForm();
    } catch (err) {
      this.panel.innerHTML = `<p class="pl-msg pl-msg--err">${esc(err.message)}</p><button class="btn pl-retry">Reintentar</button>`;
      this.panel.querySelector('.pl-retry').addEventListener('click', () => this.load());
    }
  }

  // <option> agrupados por tipo (VOR / RNAV), según el _id: WPT-VOR-MEX -> VOR.
  waypointOptions() {
    const groups = {};
    [...this.catalog.waypoints].sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach((w) => {
      (groups[w._id.split('-')[1] || 'Otros'] ??= []).push(w);
    });
    const opts = Object.entries(groups).map(([tipo, list]) =>
      `<optgroup label="${esc(tipo)}">${list.map((w) => `<option value="${esc(w._id)}">${esc(w.nombre)}</option>`).join('')}</optgroup>`);
    return `<option value="">Selecciona…</option>${opts.join('')}`;
  }

  paintForm() {
    const rutas = this.catalog.rutas.map((r) => `<option value="${esc(r._id)}">${esc(r.nombre)}</option>`).join('');
    this.panel.innerHTML = `
      <div class="pl-head"><strong>Planificar ruta</strong><button class="pl-x" aria-label="Cerrar">${icon('close', 14)}</button></div>
      <label class="field"><span class="field__label">Ruta guardada (opcional)</span>
        <select class="input pl-saved"><option value="">— elegir —</option>${rutas}</select></label>
      <label class="field"><span class="field__label">Origen</span><select class="input pl-from">${this.waypointOptions()}</select></label>
      <label class="field"><span class="field__label">Destino</span><select class="input pl-to">${this.waypointOptions()}</select></label>
      <label class="check pl-evitar"><input type="checkbox" class="pl-avoid" checked /><span>Evitar zonas militares y de seguridad</span></label>
      <div class="pl-actions"><button class="btn btn--primary pl-go">Calcular ruta</button><button class="btn pl-clear">Limpiar</button></div>
      <div class="pl-result" aria-live="polite"></div>`;
    const q = (s) => this.panel.querySelector(s);
    q('.pl-x').addEventListener('click', () => this.toggle());
    q('.pl-saved').addEventListener('change', (e) => {
      const r = this.catalog.rutas.find((x) => x._id === e.target.value);
      if (r) { q('.pl-from').value = r.origen; q('.pl-to').value = r.destino; }
    });
    q('.pl-go').addEventListener('click', () => this.calculate());
    q('.pl-clear').addEventListener('click', () => this.clear());
  }

  async calculate() {
    if (this.busy) return;
    const q = (s) => this.panel.querySelector(s);
    const [from, to] = [q('.pl-from').value, q('.pl-to').value];
    if (!from || !to) return this.showResult('<p class="pl-msg pl-msg--err">Elige origen y destino.</p>');
    if (from === to) return this.showResult('<p class="pl-msg pl-msg--err">El origen y el destino deben ser distintos.</p>');

    this.busy = true;
    const go = q('.pl-go');
    go.disabled = true; go.textContent = 'Calculando…';
    try {
      const r = await planRoute(from, to, { evitar: q('.pl-avoid').checked });
      const byId = new Map(this.catalog.waypoints.map((w) => [w._id, w]));
      const nodos = (r.ruta || []).map((id) => byId.get(id)).filter(Boolean).map((w) => ({ id: w._id, nombre: w.nombre, lat: w.lat, lng: w.lng }));
      const geocercas = (r.alertas_geocerca || []).map((a) => this.catalog.geocercas.find((g) => g._id === a.geocerca_id)).filter(Boolean);
      this.showResult(this.resultHtml(r, nodos, q('.pl-avoid').checked));
      q('.pl-fly').addEventListener('click', () => bus.emit('flight:start', {
        latlngs: r.coordenadas_simplificadas,
        label: `${nodos[0]?.nombre ?? 'Origen'} → ${nodos[nodos.length - 1]?.nombre ?? 'Destino'}`,
        source: { type: 'plan' },
      }));
      bus.emit('plan:result', { resultado: r, nodos, geocercas });
    } catch (err) {
      this.showResult(`<p class="pl-msg pl-msg--err">${esc(err.message)}</p>`);
    } finally {
      this.busy = false;
      go.disabled = false; go.textContent = 'Calcular ruta';
    }
  }

  clear() {
    const q = (s) => this.panel.querySelector(s);
    q('.pl-saved').value = ''; q('.pl-from').value = ''; q('.pl-to').value = '';
    this.showResult('');
    bus.emit('plan:clear');
  }

  showResult(markup) { this.panel.querySelector('.pl-result').innerHTML = markup; }

  // Tarjeta con el resumen del cálculo y las alertas de geocerca.
  resultHtml(r, nodos, quisoEvitar = false) {
    const km = Number(r.distancia_total_km);
    const alertas = r.alertas_geocerca || [];
    const bloqueAlertas = alertas.length
      ? `<div class="pl-alert"><strong>⚠ ${alertas.length} geocerca${alertas.length > 1 ? 's' : ''} con alerta</strong><ul>${alertas.map((a) => `<li>${esc(a.nombre)}</li>`).join('')}</ul></div>`
      : '<div class="pl-ok">Sin alertas de geocercas</div>';
    return `
      <div class="pl-sum">
        <div class="pl-row"><span>Ruta</span><b>${esc(nodos.map((n) => n.nombre).join(' → ') || (r.ruta || []).join(' → '))}</b></div>
        <div class="pl-row"><span>Distancia</span><b>${km.toFixed(1)} km · ${(km / 1.852).toFixed(1)} NM</b></div>
        <div class="pl-row"><span>Puntos</span><b>${r.coordenadas_originales} (compresión ${Number(r.kpi_compresion_pct).toFixed(0)}%)</b></div>
        <div class="pl-row"><span>Tiempo</span><b>motor ${r.tiempo_algoritmo_ms} ms · puente ${r.latencia_puente_ms} ms</b></div>
      </div><button class="btn btn--dark pl-fly">✈ Simular vuelo</button>${this.evasionHtml(r, quisoEvitar)}${bloqueAlertas}`;
  }

  // Línea informativa sobre la evasión de zonas restringidas (según lo que informe el motor en marcha).
  evasionHtml(r, quisoEvitar) {
    const ev = r.evasion;
    if (ev?.zonas_evitadas !== undefined) { // formato del primer parche
      return `<p class="pl-msg">Evasión activa: ${ev.zonas_evitadas} zonas vigiladas, ${ev.aristas_descartadas} tramos descartados.</p>`;
    }
    if (ev?.activa && ev.evadio === true) return '<p class="pl-msg">Evasión activa: la ruta no cruza zonas militares ni de seguridad.</p>';
    if (ev?.activa && ev.evadio === false) return '<p class="pl-msg pl-msg--err">No se encontró un camino que evite todas las zonas restringidas; se muestra la ruta más corta.</p>';
    if (ev && !ev.activa) return '';
    return quisoEvitar ? '<p class="pl-msg pl-msg--err">El motor en marcha no informa si evadió las zonas (falta actualizar motor_areo.py).</p>' : '';
  }
}
