/**
 * SINCRONIZACIÓN CON LA BASE DE DATOS:  store  <->  API REST (Node/Express)  <->  MongoDB
 *
 * Qué hace:
 *   1. Al abrir la app (start): descarga de la API lo dibujado a mano (fuente = "manual") de las 4 colecciones
 *      (waypoints, rutas, geocercas, marcadores) y lo carga en el store -> el panel "Elementos del proyecto" y el mapa
 *      muestran lo que hay en la base. Qué pasa con lo que solo existe en este navegador:
 *        - navegador que NUNCA sincronizó: si la base está vacía se sube todo lo local (migración); si ya tiene datos,
 *          la base manda (así los datos de ejemplo locales no "resucitan" lo que ya se borró);
 *        - navegador que YA sincronizó: lo creado sin conexión se sube; lo que otro borró en el servidor se descarta.
 *   2. Después de cada cambio del store ('store:change'): compara el store con la última copia conocida del servidor
 *      ("shadow") y envía SOLO la diferencia: POST (nuevo), PATCH (editado) o DELETE (borrado), en un orden que respeta
 *      las dependencias (waypoints antes que las rutas que los usan; rutas antes de borrar sus waypoints).
 *   3. Si el backend no responde, el trabajo sigue en local y se reintenta cada 10 s; al reconectar se sincroniza todo.
 *
 * Es "write-through": ningún componente sabe que existe la base de datos; solo usan el store como siempre.
 * Cada documento lleva fuente: "manual" para distinguirlo de la red de navegación base (datos del compañero).
 */
import { bus } from '../core/EventBus.js';
import { store, DEFAULT_AGL_FT } from '../core/store.js';
import { PLAN_API, fetchJson } from './planApi.js';

const KINDS = ['waypoint', 'marker', 'geofence', 'route'];          // orden al crear/editar (dependencias)
const DELETE_ORDER = ['route', 'geofence', 'marker', 'waypoint'];   // orden al borrar
const COL = { waypoint: 'waypoints', route: 'rutas', geofence: 'geocercas', marker: 'marcadores' };   // colecciones de MongoDB
const STORE_KEY = { waypoint: 'waypoints', route: 'routes', geofence: 'geofences', marker: 'markers' }; // arreglos del store
const SYNCED_KEY = 'aerogis.dbsync.synced.v1'; // ids que este navegador ya sincronizó con el servidor
const RETRY_MS = 10000;
const DEBOUNCE_MS = 300;

const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

/** Entidad del frontend -> documento de MongoDB (nombres de campo de la base, GeoJSON con [lng, lat]). */
export const toDb = {
  waypoint: (w) => ({ _id: w.id, nombre: w.name, lat: w.lat, lng: w.lng, ubicacion: point(w.lng, w.lat), altMode: w.altMode, altFt: w.altFt, fuente: 'manual' }),
  marker: (m) => ({ _id: m.id, nombre: m.name, descripcion: m.description || '', lat: m.lat, lng: m.lng, ubicacion: point(m.lng, m.lat), fuente: 'manual' }),
  route: (r) => ({
    _id: r.id, nombre: r.name,
    origen: r.waypointIds[0], destino: r.waypointIds[r.waypointIds.length - 1], // lo que usa el motor de Python
    waypoints: r.waypointIds.map((id, i) => ({ position: i + 1, waypoint_id: id })), // la ruta completa, en orden de vuelo
    fuente: 'manual',
  }),
  geofence: (g) => {
    const base = { _id: g.id, nombre: g.name, descripcion: g.description || '', tipo: 'restringida', fuente: 'manual' };
    if (g.shape === 'circle') return { ...base, forma: 'circulo', centro: point(g.lng, g.lat), radio_m: g.radius };
    const ring = g.latlngs.map(([la, ln]) => [ln, la]);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) ring.push(ring[0]); // GeoJSON cierra el anillo
    return { ...base, forma: 'poligono', area: { type: 'Polygon', coordinates: [ring] } };
  },
};

/** Documento de MongoDB -> entidad del frontend. */
export const fromDb = {
  waypoint: (d) => ({ id: d._id, name: d.nombre, lat: d.lat, lng: d.lng, altMode: d.altMode === 'msl' ? 'msl' : 'agl', altFt: Number.isFinite(d.altFt) ? d.altFt : DEFAULT_AGL_FT }),
  marker: (d) => ({ id: d._id, name: d.nombre, description: d.descripcion || '', lat: d.lat, lng: d.lng }),
  route: (d) => ({ id: d._id, name: d.nombre, waypointIds: [...(d.waypoints || [])].sort((a, b) => a.position - b.position).map((w) => w.waypoint_id) }),
  geofence: (d) => {
    const base = { id: d._id, name: d.nombre, description: d.descripcion || '' };
    if (d.forma === 'circulo') return { ...base, shape: 'circle', lat: d.centro.coordinates[1], lng: d.centro.coordinates[0], radius: d.radio_m };
    return { ...base, shape: 'polygon', latlngs: d.area.coordinates[0].slice(0, -1).map(([ln, la]) => [la, ln]) }; // se quita el punto de cierre
  },
};

// "Firma" de una entidad: si no cambia, no se envía nada al servidor.
const sig = (kind, item) => JSON.stringify(toDb[kind](item));

class DbSync {
  constructor() {
    this.state = 'idle';
    this.started = false;
    this.hydrated = false;
    this.running = false;
    this.again = false;
    this.wasOffline = false;
    this.timer = null;
    this.retryTimer = null;
    this.shadow = this.emptyShadow(); // lo último que se sabe que tiene el servidor: { kind: Map(id -> firma) }
  }

  // Ids sincronizados la última vez (null si este navegador nunca sincronizó).
  loadSynced() { try { return JSON.parse(localStorage.getItem(SYNCED_KEY)); } catch { return null; } }
  saveSynced() {
    try { localStorage.setItem(SYNCED_KEY, JSON.stringify(Object.fromEntries(KINDS.map((k) => [k, [...this.shadow[k].keys()]])))); } catch { /* sin almacenamiento */ }
  }

  emptyShadow() { return Object.fromEntries(KINDS.map((k) => [k, new Map()])); }

  /** Arranca la sincronización (una sola vez). */
  start() {
    if (this.started) return;
    this.started = true;
    bus.on('store:change', () => { if (this.hydrated) this.schedule(); });
    this.connect();
  }

  setState(state, detail = '') {
    if (this.state === state && !detail) return;
    this.state = state;
    bus.emit('db:status', { state, detail });
  }

  // Primera conexión: carga lo guardado en la base y lo une con lo local.
  async connect() {
    this.setState('connecting');
    try {
      await this.hydrate();
      await this.reconcile();
    } catch (err) {
      this.fail(err);
    }
  }

  fail(err) {
    if (!this.wasOffline) {
      bus.emit('toast', { message: 'Sin conexión con la base de datos: tus cambios quedan en este navegador y se enviarán al reconectar.', type: 'warning', duration: 8000 });
    }
    this.wasOffline = true;
    this.setState('offline', err.message);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => (this.hydrated ? this.reconcile() : this.connect()), RETRY_MS);
  }

  // Descarga todo lo manual de la API y lo une con el store por id: gana lo del servidor; lo que solo existe local se sube después.
  async hydrate() {
    const remote = {};
    for (const kind of KINDS) {
      const items = [];
      for (let skip = 0; ; skip += 500) {
        const page = await fetchJson(`${PLAN_API.NODE_API}/${COL[kind]}?fuente=manual&limit=500&skip=${skip}`);
        items.push(...page.items);
        if (page.items.length < 500) break;
      }
      remote[kind] = items;
    }
    this.shadow = this.emptyShadow();
    const synced = this.loadSynced();
    const remoteTotal = KINDS.reduce((n, k) => n + remote[k].length, 0);
    const merged = {};
    for (const kind of KINDS) {
      const localItems = store.data[STORE_KEY[kind]] || [];
      const localById = new Map(localItems.map((i) => [i.id, i]));
      const fromRemote = remote[kind].map((doc) => {
        const item = fromDb[kind](doc);
        this.shadow[kind].set(item.id, sig(kind, item));
        const loc = localById.get(item.id);
        // la elevación del terreno no se guarda en la base: se conserva la ya calculada si el punto no se movió
        if (kind === 'waypoint' && loc?.terrainKey && loc.lat === item.lat && loc.lng === item.lng) Object.assign(item, { terrainFt: loc.terrainFt, terrainKey: loc.terrainKey });
        return item;
      });
      const ids = new Set(fromRemote.map((i) => i.id));
      const localOnly = localItems.filter((i) => !ids.has(i.id));
      const keep = synced ? localOnly.filter((i) => !(synced[kind] || []).includes(i.id)) // ya sincronizado y ausente = lo borraron en el servidor
        : (remoteTotal === 0 ? localOnly : []);                                        // primera vez: migrar si la base está vacía
      merged[STORE_KEY[kind]] = [...fromRemote, ...keep];
    }
    this.hydrated = true;
    store.hydrate(merged); // emite 'store:change' -> lo que solo existía en local se sube en el siguiente reconcile
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reconcile(), DEBOUNCE_MS);
  }

  /** Envía a la API la diferencia entre el store y lo que tiene el servidor. Seguro de llamar varias veces seguidas. */
  async reconcile() {
    clearTimeout(this.timer);
    if (!this.hydrated) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    try {
      do {
        this.again = false;
        const ops = this.diff();
        if (!ops.length) continue;
        this.setState('saving');
        for (const op of ops) {
          await this.run(op);
          if (op.type === 'delete') this.shadow[op.kind].delete(op.id);
          else this.shadow[op.kind].set(op.id, op.sig);
        }
      } while (this.again);
      this.saveSynced();
      if (this.wasOffline) bus.emit('toast', { message: 'Base de datos conectada: cambios sincronizados.', type: 'success' });
      this.wasOffline = false;
      this.setState('online');
    } catch (err) {
      this.fail(err);
    } finally {
      this.running = false;
    }
  }

  // Lista de operaciones pendientes, en orden seguro.
  diff() {
    const ops = [];
    for (const kind of KINDS) {
      for (const item of store.list(kind)) {
        const s = sig(kind, item);
        const prev = this.shadow[kind].get(item.id);
        if (prev === undefined) ops.push({ type: 'create', kind, id: item.id, doc: toDb[kind](item), sig: s });
        else if (prev !== s) ops.push({ type: 'update', kind, id: item.id, doc: toDb[kind](item), sig: s });
      }
    }
    for (const kind of DELETE_ORDER) {
      for (const id of this.shadow[kind].keys()) if (!store.get(kind, id)) ops.push({ type: 'delete', kind, id });
    }
    return ops;
  }

  async run({ type, kind, id, doc }) {
    const base = `${PLAN_API.NODE_API}/${COL[kind]}`;
    const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const create = () => fetchJson(base, json('POST', { ...doc, audit: { created_by: 'frontend' } }));
    const update = () => fetchJson(`${base}/${id}`, json('PATCH', doc));
    if (type === 'create') {
      try { await create(); } catch (e) { if (e.status === 409) await update(); else throw e; } // ya existía: se actualiza
    } else if (type === 'update') {
      try { await update(); } catch (e) { if (e.status === 404) await create(); else throw e; } // alguien lo borró: se vuelve a crear
    } else {
      try { await fetchJson(`${base}/${id}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; }
    }
  }
}

export const dbSync = new DbSync();
export const startDbSync = () => dbSync.start();
