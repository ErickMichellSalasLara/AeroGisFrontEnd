/**
 * STORE — fuente única de verdad de los datos del proyecto (waypoints, rutas, geocercas, marcadores).
 *
 * Todos los componentes LEEN de aquí (store.list / store.get) y ESCRIBEN solo mediante sus métodos
 * (add*, update, remove, importGeoJSON). Cada escritura guarda en localStorage y emite
 * 'store:change' por el bus para que los componentes se vuelvan a pintar.
 *
 * >>> BASE DE DATOS <<<
 * localStorage sigue siendo la copia local (load/save), pero la fuente de verdad es MongoDB: el servicio
 * js/services/dbSync.js escucha 'store:change', envía a la API (Node -> MongoDB) lo que cambió y, al abrir la
 * app, carga lo guardado con store.hydrate(). El id de cada entidad ES el _id del documento en la base.
 *
 * Formato de cada entidad (todas las alturas se guardan en PIES; la unidad mostrada la decide units.js):
 *   waypoint : { id, name, lat, lng, altMode: 'agl'|'msl', altFt, terrainFt?, terrainKey? }
 *   route    : { id, name, waypointIds: [id, id, ...] }   (el orden de los ids es el orden de vuelo)
 *   geofence : { id, name, description, shape: 'circle', lat, lng, radius(m) }
 *            | { id, name, description, shape: 'polygon', latlngs: [[lat,lng], ...] }
 *   marker   : { id, name, description, lat, lng }
 */
import { bus } from './EventBus.js';
import { pathDistanceKm, samplePath, segmentHitsCircle, pointInPolygon } from './geo.js';
import { pad } from './dom.js';

/**
 * Altura sobre el suelo (AGL) con la que nace cada waypoint: 1,000 ft ≈ 305 m.
 * Referencia VFR (OACI Anexo 2): 1,000 ft sobre zonas pobladas y 500 ft en el resto.
 */
export const DEFAULT_AGL_FT = 1000;

/** Separación mínima sobre el terreno por debajo de la cual el perfil muestra una advertencia (500 ft ≈ 152 m). */
export const MIN_CLEARANCE_FT = 500;

// Clave de localStorage donde se guarda el proyecto (cambiarla "reinicia" los datos guardados).
const KEY = 'aerogis.project.v1';
// Prefijos de los ids. El id del frontend es el _id del documento en MongoDB, así que se genera con el mismo formato
// que la base (WPT-VOR-MEX, GEO-CTR-MEX...). GEO-RES = geocerca dibujada a mano: el motor de Python la trata como zona "No Volar".
const ID_PREFIX = { waypoint: 'WPT-USR-', route: 'RUT-USR-', geofence: 'GEO-RES-', marker: 'MRK-USR-' };
// Relación entre el "tipo" de entidad (singular) y el arreglo donde vive dentro de this.data.
const COLL = { waypoint: 'waypoints', route: 'routes', geofence: 'geofences', marker: 'markers' };
// Nombres automáticos de las rutas nuevas (alfabeto fonético): ALPHA, BRAVO, ...
const NATO = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET'];
// Valida un par [lng, lat] de GeoJSON (nótese que GeoJSON usa lng primero, Leaflet usa lat primero).
const validCoord = (c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

class Store {
  constructor() {
    // Si hay datos guardados los usa; si no, carga los datos de ejemplo (seed).
    this.data = this.load() || this.seed();
  }

  /* ---------- persistencia ---------- */
  // Lee el proyecto de localStorage y migra datos de versiones anteriores. Devuelve null si no hay nada.
  load() {
    try {
      const r = JSON.parse(localStorage.getItem(KEY));
      if (!(r && Array.isArray(r.waypoints))) return null;
      r.waypoints.forEach((w) => {
        if (w.altMode) return;
        // versiones previas: 1,560 ft era un valor por defecto sin referencia -> ahora AGL; otros valores se conservan como MSL
        if (!Number.isFinite(w.altFt) || w.altFt === 1560) { w.altMode = 'agl'; w.altFt = DEFAULT_AGL_FT; } else w.altMode = 'msl';
      });
      return r;
    } catch { return null; }
  }
  // Guarda TODO el proyecto en localStorage (se llama después de cada cambio).
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* almacenamiento no disponible */ }
  }
  // Datos de ejemplo para la primera vez que se abre la app.
  seed() {
    return {
      counter: 10,
      waypoints: [
        { id: 'wp1', name: 'WP-01', lat: 21.8824, lng: -102.2961, altMode: 'agl', altFt: DEFAULT_AGL_FT },
        { id: 'wp2', name: 'WP-02', lat: 21.99, lng: -102.13, altMode: 'agl', altFt: DEFAULT_AGL_FT },
        { id: 'wp3', name: 'WP-03', lat: 21.85, lng: -101.98, altMode: 'agl', altFt: DEFAULT_AGL_FT },
      ],
      routes: [{ id: 'r1', name: 'ALPHA', waypointIds: ['wp1', 'wp2', 'wp3'] }],
      geofences: [
        { id: 'g1', name: 'CZ-05', description: 'No Volar', shape: 'circle', lat: 22.03, lng: -102.0, radius: 8000 },
        { id: 'g2', name: 'CZ-03', description: 'No Volar', shape: 'circle', lat: 21.9, lng: -102.5, radius: 9000 },
      ],
      markers: [{ id: 'm1', name: 'Zona de Pruebas', description: 'Punto de interés operacional', lat: 21.93, lng: -102.2 }],
    };
  }
  // Guarda y avisa a toda la app de que algo cambió. `change` = { kind, action, id } (action: add|update|remove|terrain|import|reset).
  emit(change) {
    this.save();
    bus.emit('store:change', change);
  }

  /* ---------- helpers ---------- */
  // Arreglo de entidades de un tipo: store.list('waypoint')
  list(kind) { return this.data[COLL[kind]]; }
  // Una entidad por id: store.get('route', 'r1')
  get(kind, id) { return this.list(kind).find((i) => i.id === id); }
  // Genera un id único con el formato de la base de datos (prefijo + hora + azar): WPT-USR-LX3K9ABCD.
  uid(kind) {
    this.data.counter = (this.data.counter || 0) + 1;
    return `${ID_PREFIX[kind]}${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }
  // Devuelve el primer nombre libre generado por make(n): "WP-01", "WP-02"... sin repetir los existentes.
  uniqueName(kind, make) {
    const names = new Set(this.list(kind).map((i) => i.name.toLowerCase()));
    for (let n = 1; ; n++) {
      const c = make(n);
      if (!names.has(c.toLowerCase())) return c;
    }
  }
  // Busca un waypoint por nombre (sin distinguir mayúsculas). Lo usan la búsqueda y la edición de rutas.
  findWaypointByName(name) {
    return this.data.waypoints.find((w) => w.name.toLowerCase() === String(name).trim().toLowerCase());
  }

  /* ---------- constructores internos (sin emitir) ---------- */
  // Estos mk*() crean la entidad y la agregan a this.data SIN guardar ni notificar.
  // Se usan en la importación GeoJSON para notificar una sola vez al final.
  mkWaypoint(lat, lng, o = {}) {
    const w = { id: this.uid('waypoint'), name: o.name || this.uniqueName('waypoint', (n) => `WP-${pad(n)}`), lat, lng, altMode: o.altMode === 'msl' ? 'msl' : 'agl', altFt: Number.isFinite(o.altFt) ? o.altFt : DEFAULT_AGL_FT };
    this.data.waypoints.push(w);
    return w;
  }
  mkRoute(waypointIds, name) {
    const r = { id: this.uid('route'), name: name || this.uniqueName('route', (n) => NATO[n - 1] || `RUTA-${pad(n)}`), waypointIds: [...waypointIds] };
    this.data.routes.push(r);
    return r;
  }
  mkGeofence(o) {
    const g = {
      id: this.uid('geofence'),
      name: o.name || this.uniqueName('geofence', (n) => `CZ-${pad(n)}`),
      description: o.description ?? 'No Volar',
      shape: o.shape || 'circle',
    };
    // Una geocerca es circular (centro + radio en metros) o un polígono (lista de vértices).
    if (g.shape === 'circle') Object.assign(g, { lat: o.lat, lng: o.lng, radius: o.radius });
    else g.latlngs = o.latlngs;
    this.data.geofences.push(g);
    return g;
  }
  mkMarker(lat, lng, o = {}) {
    const m = { id: this.uid('marker'), name: o.name || this.uniqueName('marker', (n) => `MK-${pad(n)}`), description: o.description || '', lat, lng };
    this.data.markers.push(m);
    return m;
  }

  /** Altitud efectiva sobre el nivel del mar (pies). Si es AGL, suma la elevación del terreno (0 mientras se calcula). */
  mslFt(w) {
    return w.altMode === 'agl' ? (w.terrainFt ?? 0) + w.altFt : w.altFt;
  }

  /** Guarda la elevación del terreno calculada: [{id, ft, key}] (una sola notificación) */
  setTerrain(list) {
    let n = 0;
    list.forEach(({ id, ft, key }) => {
      const w = this.get('waypoint', id);
      if (!w) return;
      // terrainKey = "lat,lng" para el que se calculó; si el waypoint se mueve, deja de coincidir y se recalcula.
      w.terrainFt = ft;
      w.terrainKey = key;
      n++;
    });
    if (n) this.emit({ kind: 'waypoint', action: 'terrain' });
  }

  /* ---------- API pública ---------- */
  // Crear: devuelven la entidad creada y notifican a la app.
  addWaypoint(lat, lng, o) { const w = this.mkWaypoint(lat, lng, o); this.emit({ kind: 'waypoint', action: 'add', id: w.id }); return w; }
  addRoute(ids, name) { const r = this.mkRoute(ids, name); this.emit({ kind: 'route', action: 'add', id: r.id }); return r; }
  addGeofence(o) { const g = this.mkGeofence(o); this.emit({ kind: 'geofence', action: 'add', id: g.id }); return g; }
  addMarker(lat, lng, o) { const m = this.mkMarker(lat, lng, o); this.emit({ kind: 'marker', action: 'add', id: m.id }); return m; }

  // Editar: mezcla `patch` sobre la entidad. Ej.: store.update('waypoint', id, { altFt: 1500 })
  update(kind, id, patch) {
    const it = this.get(kind, id);
    if (!it) return null;
    Object.assign(it, patch);
    this.emit({ kind, action: 'update', id });
    return it;
  }

  // Eliminar. Si se borra un waypoint se quita también de las rutas que lo usan;
  // una ruta que se queda con menos de 2 waypoints se elimina automáticamente.
  remove(kind, id) {
    const arr = this.data[COLL[kind]];
    const i = arr.findIndex((x) => x.id === id);
    if (i < 0) return;
    arr.splice(i, 1);
    const removed = [{ kind, action: 'remove', id }];
    if (kind === 'waypoint') {
      this.data.routes = this.data.routes.filter((r) => {
        r.waypointIds = r.waypointIds.filter((w) => w !== id);
        if (r.waypointIds.length < 2) { removed.push({ kind: 'route', action: 'remove', id: r.id }); return false; }
        return true;
      });
    }
    this.save();
    removed.forEach((c) => bus.emit('store:change', c));
  }

  /* ---------- cálculos de ruta ---------- */
  // Resumen de una ruta: waypoints en orden, coordenadas, distancia total (km), altitud máxima (MSL, pies)
  // y punto medio (donde se consulta el clima de la ruta).
  routeStats(route) {
    const pts = route.waypointIds.map((id) => this.get('waypoint', id)).filter(Boolean);
    const latlngs = pts.map((p) => [p.lat, p.lng]);
    const mid = latlngs.length ? samplePath(latlngs, 3)[1] : null;
    return {
      pts,
      latlngs,
      names: pts.map((p) => p.name),
      distanceKm: pathDistanceKm(latlngs),
      maxAltFt: pts.length ? Math.max(...pts.map((p) => this.mslFt(p))) : 0,
      mid,
    };
  }

  /**
   * Geocercas que intersecta la ruta (solo en planta, NO considera altitud).
   * >>> Punto de extensión para algoritmos: aquí se puede incorporar validación por altitud/horario. <<<
   */
  conflictsFor(route) {
    const { latlngs } = this.routeStats(route);
    return this.data.geofences.filter((g) => {
      if (g.shape === 'circle') {
        const c = [g.lat, g.lng];
        if (latlngs.length === 1) return segmentHitsCircle(latlngs[0], latlngs[0], c, g.radius);
        // algún tramo (par de waypoints consecutivos) toca el círculo
        return latlngs.some((p, i) => i > 0 && segmentHitsCircle(latlngs[i - 1], p, c, g.radius));
      }
      // polígono: se revisa si algún vértice de la ruta cae dentro (aproximación)
      return latlngs.some((p) => pointInPolygon(p, g.latlngs));
    });
  }

  /* ---------- GeoJSON ---------- */
  // Exporta TODO el proyecto como FeatureCollection. El campo properties.kind indica el tipo de entidad.
  // Nota: GeoJSON usa [lng, lat] (al revés que Leaflet).
  toGeoJSON() {
    const features = [];
    this.data.waypoints.forEach((w) => features.push({
      type: 'Feature', properties: { kind: 'waypoint', name: w.name, altMode: w.altMode, altFt: w.altFt, terrainFt: w.terrainFt ?? null },
      geometry: { type: 'Point', coordinates: [w.lng, w.lat] },
    }));
    this.data.routes.forEach((r) => {
      const s = this.routeStats(r);
      features.push({
        type: 'Feature', properties: { kind: 'route', name: r.name, waypoints: s.names, distanceKm: +s.distanceKm.toFixed(3) },
        geometry: { type: 'LineString', coordinates: s.pts.map((p) => [p.lng, p.lat]) },
      });
    });
    this.data.geofences.forEach((g) => {
      if (g.shape === 'circle') {
        // GeoJSON no tiene círculos: se guarda el centro como Point y el radio (m) en properties.
        features.push({
          type: 'Feature', properties: { kind: 'geofence', shape: 'circle', name: g.name, description: g.description, radius: g.radius },
          geometry: { type: 'Point', coordinates: [g.lng, g.lat] },
        });
      } else {
        // El anillo de un Polygon debe cerrarse (primer punto = último punto).
        const ring = g.latlngs.map(([la, ln]) => [ln, la]);
        if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) ring.push(ring[0]);
        features.push({
          type: 'Feature', properties: { kind: 'geofence', shape: 'polygon', name: g.name, description: g.description },
          geometry: { type: 'Polygon', coordinates: [ring] },
        });
      }
    });
    this.data.markers.forEach((m) => features.push({
      type: 'Feature', properties: { kind: 'marker', name: m.name, description: m.description },
      geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
    }));
    return { type: 'FeatureCollection', features };
  }

  /** Importa GeoJSON. Lanza Error si es inválido. Devuelve conteo por tipo. */
  importGeoJSON(gj, { replace = false } = {}) {
    // Acepta FeatureCollection, un Feature suelto o una geometría suelta.
    let features;
    if (gj?.type === 'FeatureCollection' && Array.isArray(gj.features)) features = gj.features;
    else if (gj?.type === 'Feature') features = [gj];
    else if (gj?.type && gj.coordinates) features = [{ type: 'Feature', properties: {}, geometry: gj }];
    else throw new Error('El archivo no es un GeoJSON válido.');

    // Copia de seguridad: si algo falla a la mitad, se restaura y no queda el proyecto a medias.
    const backup = JSON.parse(JSON.stringify(this.data));
    try {
      if (replace) Object.assign(this.data, { waypoints: [], routes: [], geofences: [], markers: [] });
      const counts = { waypoint: 0, route: 0, geofence: 0, marker: 0 };

      // 1ª pasada: puntos (waypoints, marcadores, geocercas circulares). Van primero porque las rutas los reutilizan.
      for (const f of features) {
        const g = f?.geometry;
        const p = f?.properties || {};
        if (g?.type !== 'Point' || !validCoord(g.coordinates)) continue;
        const [lng, lat] = g.coordinates;
        if (p.kind === 'geofence' || p.shape === 'circle') {
          this.mkGeofence({ name: p.name, description: p.description, shape: 'circle', lat, lng, radius: Number(p.radius) > 0 ? Number(p.radius) : 1000 });
          counts.geofence++;
        } else if (p.kind === 'marker') {
          this.mkMarker(lat, lng, { name: p.name, description: p.description });
          counts.marker++;
        } else if (p.kind === 'waypoint') {
          const hasAlt = typeof p.altFt === 'number' && Number.isFinite(p.altFt);
          // sin altMode en el archivo, una altitud explícita se interpreta como fija (MSL)
          this.mkWaypoint(lat, lng, { name: p.name, altFt: hasAlt ? p.altFt : undefined, altMode: p.altMode || (hasAlt ? 'msl' : 'agl') });
          counts.waypoint++;
        } else {
          // Point sin "kind" (GeoJSON de otra fuente) -> se importa como marcador.
          this.mkMarker(lat, lng, { name: p.name, description: p.description });
          counts.marker++;
        }
      }
      // 2ª pasada: líneas (rutas) y polígonos (geocercas)
      for (const f of features) {
        const g = f?.geometry;
        const p = f?.properties || {};
        if (g?.type === 'LineString' && g.coordinates.length >= 2 && g.coordinates.every(validCoord)) {
          // Cada vértice de la línea se enlaza con un waypoint existente en esa coordenada, o se crea uno nuevo.
          const ids = g.coordinates.map(([lng, lat], i) => {
            const hit = this.data.waypoints.find((w) => Math.abs(w.lat - lat) < 1e-6 && Math.abs(w.lng - lng) < 1e-6);
            if (hit) return hit.id;
            counts.waypoint++;
            return this.mkWaypoint(lat, lng, { name: Array.isArray(p.waypoints) && p.waypoints[i] && !this.findWaypointByName(p.waypoints[i]) ? p.waypoints[i] : undefined }).id;
          });
          this.mkRoute(ids, p.name && !this.data.routes.some((r) => r.name === p.name) ? p.name : undefined);
          counts.route++;
        } else if (g?.type === 'Polygon' && Array.isArray(g.coordinates?.[0]) && g.coordinates[0].length >= 4 && g.coordinates[0].every(validCoord)) {
          // Se descarta el último punto (repite al primero) y se pasa de [lng,lat] a [lat,lng].
          const ring = g.coordinates[0].slice(0, -1).map(([lng, lat]) => [lat, lng]);
          this.mkGeofence({ name: p.name, description: p.description, shape: 'polygon', latlngs: ring });
          counts.geofence++;
        }
      }
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (!total) throw new Error('El GeoJSON no contiene geometrías compatibles (Point, LineString, Polygon).');
      this.emit({ kind: 'all', action: 'import' });
      return counts;
    } catch (err) {
      this.data = backup;
      throw err;
    }
  }

  /** Reemplaza todo el proyecto con lo cargado de la base de datos (lo llama dbSync al abrir la app). */
  hydrate({ waypoints, routes, geofences, markers }) {
    Object.assign(this.data, { waypoints, routes, geofences, markers });
    this.emit({ kind: 'all', action: 'hydrate' });
  }

  // Borra todo el proyecto (no se usa en la interfaz actual; disponible para pruebas o botón "Nuevo proyecto").
  resetAll() {
    Object.assign(this.data, { waypoints: [], routes: [], geofences: [], markers: [] });
    this.emit({ kind: 'all', action: 'reset' });
  }
}

// Instancia única compartida por toda la aplicación (patrón singleton).
export const store = new Store();
