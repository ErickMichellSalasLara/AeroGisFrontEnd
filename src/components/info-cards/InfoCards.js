/**
 * Tarjetas flotantes con el detalle de lo seleccionado (waypoint, ruta, geocerca, marcador). Muestran datos, clima y botones editar/eliminar.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { store } from '../../js/core/store.js';
import { fmtLat, fmtLng } from '../../js/core/geo.js';
import { fmtAlt } from '../../js/core/units.js';
import { fetchPoint } from '../../js/services/weather.js';

// Título de cada tipo de tarjeta.
const TITLES = {
  waypoint: ['Waypoint', 'Punto de navegación seleccionado'],
  route: ['Ruta', 'Ruta seleccionada'],
  geofence: ['Geocerca', 'Zona delimitada seleccionada'],
  marker: ['Marcador', 'Punto de interés seleccionado'],
};

/** Tarjetas flotantes de detalle (una por elemento seleccionado, apiladas arriba a la izquierda). */
// Una tarjeta por elemento; se abren con 'select' y se actualizan con 'store:change'.
export class InfoCards {
  constructor(root) {
    loadCSS(new URL('./InfoCards.css', import.meta.url));
    this.root = root;
    root.className = 'info-stack';
    this.cards = new Map();

    bus.on('select', ({ type, id }) => this.show(type, id));
    bus.on('store:change', (c) => {
      if (c.action === 'remove' || c.action === 'reset' || c.action === 'import') {
        [...this.cards.keys()].forEach((key) => {
          const [t, id] = key.split(':');
          if (!store.get(t, id)) this.close(t, id, false);
        });
      }
      this.cards.forEach((_, key) => { const [t, id] = key.split(':'); this.paint(t, id); });
    });
    bus.on('units:change', () => this.cards.forEach((_, key) => { const [t, id] = key.split(':'); this.paint(t, id); }));
  }

  // Abre (o refresca) la tarjeta del elemento.
  show(type, id) {
    const key = `${type}:${id}`;
    if (!store.get(type, id)) return;
    if (!this.cards.has(key)) {
      // una sola tarjeta por tipo para mantener la pantalla limpia
      [...this.cards.keys()].filter((k) => k.startsWith(`${type}:`)).forEach((k) => { const [t, i] = k.split(':'); this.close(t, i, false); });
      const el = html('<article class="info-card"></article>');
      this.cards.set(key, el);
      this.root.appendChild(el);
    }
    this.paint(type, id);
    if (type === 'route') bus.emit('profile:open', { routeId: id });
  }

  // Cierra la tarjeta; notify avisa al mapa para quitar la selección.
  close(type, id, notify = true) {
    const key = `${type}:${id}`;
    this.cards.get(key)?.remove();
    this.cards.delete(key);
    if (notify) bus.emit('deselect', { type, id });
  }

  /** Altitud del waypoint: valor configurado + equivalencia (AGL <-> MSL) con el terreno */
  // Filas de altitud del waypoint: modo (AGL/MSL), altura configurada, altitud MSL real y terreno, en la unidad elegida.
  altRows(it) {
    const terr = it.terrainFt;
    const agl = it.altMode === 'agl';
    const main = agl ? `${fmtAlt(it.altFt)} sobre el suelo` : `${fmtAlt(it.altFt)} MSL (fija)`;
    let sub;
    let warn = '';
    if (terr == null) sub = 'Terreno: calculando…';
    else if (agl) sub = `≈ ${fmtAlt(it.altFt + terr)} MSL · terreno ${fmtAlt(terr)}`;
    else {
      sub = `≈ ${fmtAlt(Math.max(0, it.altFt - terr))} sobre el suelo · terreno ${fmtAlt(terr)}`;
      if (it.altFt < terr) warn = '<div class="ic-warn">⚠ La altitud fija queda bajo el terreno</div>';
    }
    return `<div class="ic-row">${icon('mountain', 13)} Alt: ${main}</div><div class="ic-sub">${sub}</div>${warn}`;
  }

  // Filas de datos específicas de cada tipo (distancias, coordenadas, radio...).
  rows(type, it) {
    if (type === 'waypoint') {
      return `
        <div class="ic-row ic-row--split"><span>${icon('pin', 13)} Lat: ${fmtLat(it.lat)}</span><span class="ic-sep"></span><span>Long: ${fmtLng(it.lng)}</span></div>
        ${this.altRows(it)}
        <div class="ic-row">${icon('cloud', 13)} Clima: <span data-wx>Cargando…</span></div>`;
    }
    if (type === 'route') {
      const s = store.routeStats(it);
      const mids = s.names.slice(1, -1);
      const conflicts = store.conflictsFor(it);
      return `
        <div class="ic-row"><i class="ic-dot"></i>Punto de Origen: ${esc(s.names[0] ?? '—')}</div>
        <div class="ic-row"><i class="ic-dot"></i>Punto de Destino: ${esc(s.names[s.names.length - 1] ?? '—')}</div>
        <div class="ic-row"><i class="ic-dot"></i>Waypoints Intermedios: ${mids.length ? esc(mids.join(', ')) : 'Ninguno'}</div>
        <div class="ic-row ic-row--split"><span>Dist. Tot: ${s.distanceKm.toFixed(1)} km</span><span class="ic-sep"></span><span>Elev. Máx: ${fmtAlt(s.maxAltFt)}</span></div>
        <div class="ic-row">${icon('cloud', 13)} Clima: <span data-wx>Cargando…</span></div>
        ${conflicts.length ? `<div class="ic-warn">⚠ Cruza geocerca: ${esc(conflicts.map((c) => c.name).join(', '))}</div>` : ''}
        <button class="btn btn--dark ic-fly" data-act="fly">✈ Simular vuelo</button>`;
    }
    if (type === 'geofence') {
      return `
        <div class="ic-row">Tipo: ${it.shape === 'circle' ? 'Circular' : 'Polígono'}</div>
        ${it.shape === 'circle' ? `<div class="ic-row">Radio: ${(it.radius / 1000).toFixed(2)} km</div><div class="ic-row ic-row--split"><span>Lat: ${fmtLat(it.lat)}</span><span class="ic-sep"></span><span>Long: ${fmtLng(it.lng)}</span></div>` : `<div class="ic-row">Vértices: ${it.latlngs.length}</div>`}
        <div class="ic-row ic-row--danger">Estado: ${esc(it.description || 'No Volar')}</div>`;
    }
    return `
      <div class="ic-row ic-row--split"><span>${icon('pin', 13)} Lat: ${fmtLat(it.lat)}</span><span class="ic-sep"></span><span>Long: ${fmtLng(it.lng)}</span></div>
      ${it.description ? `<div class="ic-row">${esc(it.description)}</div>` : ''}`;
  }

  // Dibuja la tarjeta. Los textos del usuario pasan por esc() para evitar inyección de HTML.
  paint(type, id) {
    const key = `${type}:${id}`;
    const el = this.cards.get(key);
    const it = store.get(type, id);
    if (!el || !it) return;
    const [label, sub] = TITLES[type];
    el.innerHTML = `
      <header class="ic-head">
        <div><h3>${label} ${esc(it.name)}</h3><p>${sub}</p></div>
        <button class="ic-close" aria-label="Cerrar">${icon('close', 14)}</button>
      </header>
      <div class="ic-body">${this.rows(type, it)}</div>
      <footer class="ic-actions">
        <button class="btn" data-act="delete">Eliminar</button>
        <button class="btn btn--dark" data-act="edit">Editar</button>
      </footer>`;
    el.querySelector('.ic-close').addEventListener('click', () => this.close(type, id));
    el.querySelector('[data-act="edit"]').addEventListener('click', () => bus.emit('modal:edit', { type, id }));
    el.querySelector('[data-act="fly"]')?.addEventListener('click', () => bus.emit('flight:start', { latlngs: store.routeStats(it).latlngs, label: it.name, source: { type: 'route', id } }));
    el.querySelector('[data-act="delete"]').addEventListener('click', () =>
      bus.emit('modal:confirm', {
        title: `Eliminar ${label.toLowerCase()}`,
        message: `¿Seguro que deseas eliminar "${it.name}"?${type === 'waypoint' ? ' Las rutas que lo usen se actualizarán.' : ''} Esta acción no se puede deshacer.`,
        confirmLabel: 'Eliminar',
        onConfirm: () => { this.close(type, id); store.remove(type, id); },
      }));
    if (type === 'waypoint' || type === 'route') this.loadWeather(type, it, el);
  }

  // Pide el viento a weather.fetchPoint y lo coloca en la tarjeta cuando llega.
  async loadWeather(type, it, el) {
    const target = type === 'waypoint' ? { lat: it.lat, lng: it.lng } : store.routeStats(it).mid;
    const out = el.querySelector('[data-wx]');
    if (!target || !out) return;
    try {
      const w = await fetchPoint(target.lat, target.lng);
      if (out.isConnected) out.textContent = w.text;
    } catch {
      if (out.isConnected) out.textContent = 'No disponible';
    }
  }
}
