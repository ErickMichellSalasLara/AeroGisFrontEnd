/**
 * Ventanas modales: formularios de edición (waypoint, ruta, geocerca, marcador) y diálogos de confirmación.
 * Se abren con los eventos 'modal:edit' y 'modal:confirm'. Toda escritura pasa por el store.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { store } from '../../js/core/store.js';
import { ftToUnit, unitToFt, unitLabel, fmtAlt } from '../../js/core/units.js';

// Definición declarativa de los campos de cada tipo: agregar un campo aquí lo agrega al formulario.
const FIELDS = {
  waypoint: [
    { key: 'name', label: 'Nombre', type: 'text' },
    { key: 'lat', label: 'Latitud (°)', type: 'number', step: 'any', min: -90, max: 90 },
    { key: 'lng', label: 'Longitud (°)', type: 'number', step: 'any', min: -180, max: 180 },
    {
      key: 'altMode', label: 'Referencia de altitud', type: 'select',
      options: [['agl', 'Altura sobre el suelo (AGL)'], ['msl', 'Altitud fija sobre el nivel del mar (MSL)']],
    },
    { key: 'altFt', label: '', type: 'number', step: 'any', unit: true },
  ],
  route: [
    { key: 'name', label: 'Nombre', type: 'text' },
    { key: 'sequence', label: 'Secuencia de waypoints (separados por coma)', type: 'text' },
  ],
  geofence: [
    { key: 'name', label: 'Nombre', type: 'text' },
    { key: 'description', label: 'Estado / descripción', type: 'text', optional: true },
    { key: 'lat', label: 'Latitud centro (°)', type: 'number', step: 'any', min: -90, max: 90, only: 'circle' },
    { key: 'lng', label: 'Longitud centro (°)', type: 'number', step: 'any', min: -180, max: 180, only: 'circle' },
    { key: 'radius', label: 'Radio (m)', type: 'number', step: '1', min: 50, only: 'circle' },
  ],
  marker: [
    { key: 'name', label: 'Nombre', type: 'text' },
    { key: 'description', label: 'Descripción', type: 'text', optional: true },
    { key: 'lat', label: 'Latitud (°)', type: 'number', step: 'any', min: -90, max: 90 },
    { key: 'lng', label: 'Longitud (°)', type: 'number', step: 'any', min: -180, max: 180 },
  ],
};
const TITLE = { waypoint: 'Editar waypoint', route: 'Editar ruta', geofence: 'Editar geocerca', marker: 'Editar marcador' };
// Límites de altitud aceptados (en pies) para validar la captura.
const ALT_MIN_MSL_FT = -500;
const ALT_MAX_FT = 60000;
const round1 = (v) => Math.round(v * 10) / 10;

/** Diálogos modales: edición de entidades y confirmaciones. */
// Escucha 'modal:edit' y 'modal:confirm'.
export class Modal {
  constructor(root) {
    loadCSS(new URL('./Modal.css', import.meta.url));
    this.root = root;
    bus.on('modal:edit', ({ type, id }) => this.edit(type, id));
    bus.on('modal:confirm', (opts) => this.confirm(opts));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  close() { this.root.innerHTML = ''; }

  // Estructura común (fondo oscuro + caja) de cualquier modal.
  shell(inner) {
    this.close();
    const overlay = html(`<div class="modal-overlay"><div class="modal" role="dialog" aria-modal="true">${inner}</div></div>`);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) this.close(); });
    this.root.appendChild(overlay);
    return overlay;
  }

  // Diálogo de confirmación; ejecuta onConfirm solo si el usuario acepta.
  confirm({ title, message, confirmLabel = 'Aceptar', onConfirm }) {
    const o = this.shell(`
      <h3>${esc(title)}</h3><p class="modal__msg">${esc(message)}</p>
      <div class="modal__actions"><button class="btn" data-no>Cancelar</button><button class="btn btn--danger" data-yes>${esc(confirmLabel)}</button></div>`);
    o.querySelector('[data-no]').addEventListener('click', () => this.close());
    o.querySelector('[data-yes]').addEventListener('click', () => { this.close(); onConfirm?.(); });
    o.querySelector('[data-yes]').focus();
  }

  // HTML de un campo según su definición en FIELDS.
  fieldHTML(f, it) {
    const id = `f-${f.key}`;
    let value;
    if (f.key === 'sequence') value = store.routeStats(it).names.join(', ');
    else if (f.unit) value = round1(ftToUnit(it[f.key]));
    else value = it[f.key] ?? '';

    const label = f.unit ? `<label class="field__label" for="${id}" data-altlabel></label>` : `<label class="field__label" for="${id}">${f.label}</label>`;
    const control = f.type === 'select'
      ? `<select class="input" id="${id}" name="${f.key}">${f.options.map(([v, l]) => `<option value="${v}" ${v === it[f.key] ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input class="input" id="${id}" name="${f.key}" type="${f.type}" value="${esc(value)}" ${f.step ? `step="${f.step}"` : ''} />`;
    const note = f.unit ? '<span class="modal__note" data-altnote></span>' : '';
    return `<div class="field">${label}${control}${note}<span class="field__error" data-err="${f.key}"></span></div>`;
  }

  // Abre el formulario de edición, valida y guarda con store.update.
  edit(type, id) {
    const it = store.get(type, id);
    if (!it) return;
    const fields = FIELDS[type].filter((f) => !f.only || f.only === it.shape);
    const o = this.shell(`
      <h3>${TITLE[type]}</h3>
      <form class="modal__form" novalidate>
        ${fields.map((f) => this.fieldHTML(f, it)).join('')}
        <div class="modal__actions"><button type="button" class="btn" data-no>Cancelar</button><button type="submit" class="btn btn--dark">Guardar</button></div>
      </form>`);
    o.querySelector('[data-no]').addEventListener('click', () => this.close());
    o.querySelector('input').focus();
    if (type === 'waypoint') this.wireAltitude(o, it);
    o.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = this.validate(type, it, fields, new FormData(e.currentTarget), o);
      if (!res) return;
      store.update(type, id, res);
      this.close();
      bus.emit('toast', { message: 'Cambios guardados', type: 'success' });
    });
  }

  /** Etiqueta dinámica, conversión AGL<->MSL y nota con el terreno del waypoint. */
  wireAltitude(o, it) {
    const modeSel = o.querySelector('[name="altMode"]');
    const altIn = o.querySelector('[name="altFt"]');
    const lbl = o.querySelector('[data-altlabel]');
    const note = o.querySelector('[data-altnote]');
    const terrain = it.terrainFt;
    let prev = modeSel.value;

    const paint = () => {
      const agl = modeSel.value === 'agl';
      lbl.textContent = agl ? `Altura sobre el suelo (${unitLabel()})` : `Altitud sobre el nivel del mar (${unitLabel()})`;
      const v = Number(altIn.value);
      if (terrain == null) { note.textContent = 'Elevación del terreno: calculando…'; return; }
      if (!Number.isFinite(v) || altIn.value.trim() === '') { note.textContent = `Terreno en este punto: ${fmtAlt(terrain)}`; return; }
      const ft = unitToFt(v);
      note.textContent = agl
        ? `Terreno: ${fmtAlt(terrain)} · Altitud resultante: ${fmtAlt(terrain + ft)} MSL`
        : `Terreno: ${fmtAlt(terrain)} · Equivale a ${fmtAlt(ft - terrain)} sobre el suelo${ft < terrain ? ' (¡bajo el terreno!)' : ''}`;
    };

    modeSel.addEventListener('change', () => {
      const v = Number(altIn.value);
      // conserva la altitud real del punto al cambiar de referencia
      if (terrain != null && Number.isFinite(v) && altIn.value.trim() !== '') {
        const ft = unitToFt(v);
        const next = prev === 'agl' && modeSel.value === 'msl' ? terrain + ft : Math.max(0, ft - terrain);
        altIn.value = round1(ftToUnit(next));
      }
      prev = modeSel.value;
      paint();
    });
    altIn.addEventListener('input', paint);
    paint();
  }

  /** Valida y devuelve el patch, o null mostrando errores. */
  // Valida los datos capturados y muestra errores por campo; la altitud se convierte de la unidad elegida a pies.
  validate(type, it, fields, fd, overlay) {
    const patch = {};
    let ok = true;
    const err = (k, m) => { overlay.querySelector(`[data-err="${k}"]`).textContent = m; overlay.querySelector(`[name="${k}"]`).classList.add('is-invalid'); ok = false; };
    overlay.querySelectorAll('.is-invalid').forEach((i) => i.classList.remove('is-invalid'));
    overlay.querySelectorAll('[data-err]').forEach((s) => { s.textContent = ''; });

    for (const f of fields) {
      const raw = String(fd.get(f.key) ?? '').trim();
      if (f.key === 'sequence') continue;
      if (f.type === 'select') { patch[f.key] = raw; continue; }
      if (f.type === 'number') {
        const n = Number(raw);
        if (raw === '' || !Number.isFinite(n)) { err(f.key, 'Ingresa un número válido.'); continue; }
        if (f.unit) {
          const ft = unitToFt(n);
          const agl = fd.get('altMode') === 'agl';
          if (agl && ft < 0) err(f.key, 'La altura sobre el suelo debe ser ≥ 0.');
          else if (!agl && ft < ALT_MIN_MSL_FT) err(f.key, `La altitud debe ser ≥ ${fmtAlt(ALT_MIN_MSL_FT)}.`);
          else if (ft > ALT_MAX_FT) err(f.key, `El máximo permitido es ${fmtAlt(ALT_MAX_FT)}.`);
          else patch[f.key] = Math.round(ft * 100) / 100;
        } else if (f.min !== undefined && n < f.min) err(f.key, `Debe ser ≥ ${f.min}.`);
        else if (f.max !== undefined && n > f.max) err(f.key, `Debe ser ≤ ${f.max}.`);
        else patch[f.key] = n;
      } else if (!raw && !f.optional) err(f.key, 'Este campo es obligatorio.');
      else patch[f.key] = raw;
    }
    if (patch.name) {
      const dup = store.list(type).some((x) => x.id !== it.id && x.name.toLowerCase() === patch.name.toLowerCase());
      if (dup) err('name', 'Ya existe un elemento con ese nombre.');
    }
    if (type === 'route') {
      const names = String(fd.get('sequence')).split(',').map((s) => s.trim()).filter(Boolean);
      const ids = names.map((n) => store.findWaypointByName(n)?.id);
      if (names.length < 2) err('sequence', 'Indica al menos 2 waypoints.');
      else if (ids.includes(undefined)) err('sequence', `No existe: ${names.filter((_, i) => !ids[i]).join(', ')}`);
      else patch.waypointIds = ids;
    }
    return ok ? patch : null;
  }
}
