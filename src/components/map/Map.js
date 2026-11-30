/**
 * COMPONENTE: Mapa (Leaflet)
 *
 * Responsabilidades:
 *  1) Dibujar en el mapa lo que hay en el store (waypoints, rutas, geocercas, marcadores).
 *  2) Gestionar los "modos de dibujo" (seleccionar, waypoint, ruta, geocerca, marcador) y los clics del usuario.
 *  3) Mostrar el mapa base (oscuro / satélite) y la capa de imagen satelital GOES con transparencia.
 *
 * Este componente NO guarda datos propios del proyecto: siempre los lee del store y, cuando el usuario
 * crea/mueve algo, llama a los métodos add y update del store. El store notifica y este componente se redibuja (render()).
 *
 * Eventos del bus que ESCUCHA : store:change, layers:change, basemap:set, satellite:product, mode:request,
 *                               route:finish, map:flyTo, map:fitAll, select, deselect, sidebar:toggled
 * Eventos del bus que EMITE   : select, profile:open, mode:changed, draft:change, toast
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { esc } from '../../js/core/dom.js';
import { store } from '../../js/core/store.js';
import { analyzeRoute } from '../../js/services/routeApi.js';
import { loadGeofences } from '../../js/services/planApi.js';
import { createPlaneIcon } from '../../js/core/icons.js';
import { buildTrack, FlightSim, pathUpTo, flightMinutes } from '../../js/services/flightSim.js';
import { layerState, setLayer } from '../../js/core/layerState.js';
import { SAT_PRODUCTS, satState, satUrl } from '../../js/services/satellite.js';

// Mapas base disponibles. Cada uno es una lista de capas de tiles (el oscuro lleva una segunda con etiquetas).
// Para agregar otro mapa base: añadir una entrada aquí y un botón en card-control/CardControl.js.
const BASEMAPS = {
  // Esri (sin API key). El mapa oscuro lleva una capa extra con etiquetas.
  dark: [
    { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', opts: { maxNativeZoom: 16, maxZoom: 19, attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ' } },
    { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', opts: { maxNativeZoom: 16, maxZoom: 19 } },
  ],
  satellite: [
    { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', opts: { maxZoom: 19, attribution: 'Tiles &copy; Esri' } },
  ],
};

// Colores de los elementos dibujados (coinciden con los tokens de global.css):
// ruta normal (verde), ruta que cruza una geocerca (ámbar, punteada) y geocercas (rojo).
const ROUTE_COLOR = '#4cd13b';
const WARN_COLOR = '#ffb020';
const ANALYSIS_COLOR = '#5568ff'; // línea punteada con la respuesta del backend
const PLAN_COLOR = '#22d3ee'; // ruta calculada por el motor de Python
const GEOFENCE_COLOR = '#d6293e';
// Tipos de zona de la base de datos, según el prefijo del _id (GEO-CTR-..., GEO-BAM-..., GEO-SEC-...).
const ZONE_KINDS = {
  CTR: { color: '#3b82f6', label: 'Aeropuerto (CTR)' },
  BAM: { color: '#ef4444', label: 'Base aérea militar' },
  SEC: { color: '#d946ef', label: 'Zona de seguridad' },
};
const zoneKind = (id) => ZONE_KINDS[String(id).split('-')[1]] || { color: '#94a3b8', label: 'Zona' };

// Vuelos de muestra para la interfaz (de tu compañero de frontend); se conectarán a la base de datos más adelante.
const SAMPLE_FLIGHTS = [
  { id: 'demo-1', name: 'Vuelo AGS-MEX 101', origin: 'Aguascalientes', destination: 'Ciudad de México', lat: 21.92, lng: -102.15, heading: 45 },
  { id: 'demo-2', name: 'Vuelo AGS-GDL 205', origin: 'Aguascalientes', destination: 'Guadalajara', lat: 21.98, lng: -102.27, heading: 225 },
  { id: 'demo-3', name: 'Vuelo AGS-SLP 310', origin: 'Aguascalientes', destination: 'San Luis Potosí', lat: 21.82, lng: -102.05, heading: 90 },
];

/** Visor Leaflet: renderiza el store, gestiona modos de dibujo y capas meteorológicas. */
export class MapView {
  constructor(root) {
    loadCSS(new URL('./Map.css', import.meta.url));
    this.root = root;
    // tamaño inline: Leaflet mide el contenedor al crearse, antes de que Map.css termine de cargar
    root.innerHTML = '<div class="map-canvas" style="position:absolute;inset:0"></div>';
    // Leaflet se carga como <script> global en index.html
    this.L = window.L;
    // --- Estado interno del componente ---
    // modo activo: select | waypoint | route | geofence | marker
    this.mode = 'select';
    // borrador de lo que se está dibujando (ruta en construcción o geocerca a medias)
    this.draft = null;
    // última posición del mouse (para la línea guía del borrador)
    this.cursor = null;
    // elemento resaltado, formato "tipo:id" (ej. "waypoint:wp1")
    this.selected = new Set();
    // capa Leaflet de la imagen satelital (null si está apagada)
    this.sat = null;

    const L = this.L;
    // doubleClickZoom desactivado: el doble clic haría zoom y chocaría con la creación de puntos.
    this.map = L.map(root.firstElementChild, { zoomControl: false, doubleClickZoom: false, center: [21.92, -102.15], zoom: 10 });
    L.control.zoom({ position: 'bottomleft' }).addTo(this.map);
    // "Panes" = capas de apilamiento (z-index). Garantizan el orden: satélite < geocercas < rutas < marcadores.
    [['satPane', 340], ['gfPane', 395], ['routePane', 410]].forEach(([n, z]) => { this.map.createPane(n).style.zIndex = z; });

    // Un layerGroup por tipo de entidad; se limpian y rellenan en cada render().
    // draft (borrador) y search (resultado de búsqueda) están siempre visibles.
    this.groups = {
      waypoints: L.layerGroup(), routes: L.layerGroup(), geofences: L.layerGroup(), markers: L.layerGroup(),
      draft: L.layerGroup().addTo(this.map), search: L.layerGroup().addTo(this.map),
      analysis: L.layerGroup().addTo(this.map), // resultado del backend (se limpia si la ruta se borra)
      plan: L.layerGroup().addTo(this.map),     // ruta del planificador (origen/destino) + geocercas en alerta
      zones: L.layerGroup().addTo(this.map),    // zonas aéreas de la base de datos (siempre dibujadas, ver renderZones)
      flights: L.layerGroup().addTo(this.map),  // aviones de muestra
      flight: L.layerGroup().addTo(this.map),   // avión animado que recorre la ruta activa (ver startFlight)
    };

    this.base = null;
    this.setBasemap('dark');
    this.bind();
    this.render();
    this.loadZones(); // dibuja las geocercas de la base de datos (necesita el backend Node encendido)

    // re-mide cuando el contenedor tenga tamaño real y ante cualquier cambio posterior
    new ResizeObserver(() => this.map.invalidateSize()).observe(root);
    requestAnimationFrame(() => { this.map.invalidateSize(); this.fitAll(); });
  }

  /* ---------------- enlaces con el bus ---------------- */
  // Conecta el mapa con el resto de componentes (bus) y con los eventos del propio mapa/teclado.
  bind() {
    bus.on('store:change', () => this.render());
    bus.on('layers:change', ({ id, opacity }) => {
      if (id === 'zones') this.renderZones();
      else if (id === 'satellite') {
        // visibilidad/producto lo resuelve syncSatellite; la opacidad se aplica sin recrear la capa
        if (this.sat && this.map.hasLayer(this.sat) && layerState.satellite.visible) this.sat.setOpacity(opacity);
        else this.syncSatellite();
      } else this.render();
    });
    bus.on('basemap:set', ({ id }) => this.setBasemap(id));
    bus.on('satellite:product', () => this.syncSatellite());
    bus.on('mode:request', ({ mode }) => this.setMode(mode));
    bus.on('route:finish', () => this.finishRoute());
    bus.on('analysis:result', (p) => this.showAnalysis(p));
    bus.on('plan:result', (p) => this.showPlan(p));
    bus.on('plan:clear', () => { this.groups.plan.clearLayers(); if (this.flight?.params.source?.type === 'plan') this.stopFlight(); });
    // Animación del avión (la controla FlightControl por el bus)
    bus.on('flight:start', (p) => this.startFlight(p));
    bus.on('flight:restart', () => this.flight && this.startFlight(this.flight.params));
    bus.on('flight:pause', () => { this.flight?.sim.pause(); this.emitFlight(); });
    bus.on('flight:resume', () => { this.flight?.sim.resume(); this.emitFlight(); });
    bus.on('flight:speed', ({ mult }) => { this.flight?.sim.setSpeed(mult); this.emitFlight(); });
    bus.on('flight:stop', () => this.stopFlight());
    bus.on('map:flyTo', (p) => this.flyTo(p));
    bus.on('map:fitAll', () => this.fitAll());
    bus.on('select', ({ type, id }) => { this.selected = new Set([`${type}:${id}`]); this.render(); });
    bus.on('deselect', ({ type, id }) => { this.selected.delete(`${type}:${id}`); this.render(); });
    bus.on('sidebar:toggled', () => this.map.invalidateSize());

    this.map.on('click', (e) => this.onMapClick(e));
    this.map.on('mousemove', (e) => this.onMouseMove(e));
    window.addEventListener('resize', () => this.map.invalidateSize());
    // Atajos de teclado: Esc cancela y vuelve a "seleccionar"; Enter finaliza la ruta en construcción.
    document.addEventListener('keydown', (e) => {
      if (/input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'Escape') this.setMode('select');
      if (e.key === 'Enter' && this.mode === 'route') this.finishRoute();
    });
  }

  // Cambia el mapa base (quita las capas del anterior y pone las del nuevo, siempre al fondo).
  setBasemap(id) {
    const cfg = BASEMAPS[id] || BASEMAPS.dark;
    this.base?.forEach((l) => this.map.removeLayer(l));
    this.base = cfg.map((c) => this.L.tileLayer(c.url, c.opts).addTo(this.map));
    this.base.forEach((l) => l.bringToBack());
    this.base[0].bringToBack();
  }

  /* ---------------- render de entidades ---------------- */
  // Redibuja TODO desde el store (los volúmenes son pequeños, así que es simple y rápido).
  // Si en el futuro hay miles de elementos, aquí es donde conviene optimizar (actualizar solo lo que cambió).
  render() {
    const g = this.groups;
    // si la ruta analizada ya no existe, se quita su resultado del backend
    if (this.flight?.params.source?.type === 'route' && !store.get('route', this.flight.params.source.id)) this.stopFlight(); // se borró la ruta del avión
    if (this.analysisRouteId && !store.get('route', this.analysisRouteId)) { g.analysis.clearLayers(); this.analysisRouteId = null; }
    ['waypoints', 'routes', 'geofences', 'markers'].forEach((k) => g[k].clearLayers());
    this.renderGeofences();
    this.renderRoutes();
    this.renderWaypoints();
    this.renderMarkers();
    this.renderFlights();
    // Muestra u oculta cada grupo según las casillas del Gestor de Capas (layerState).
    ['geofences', 'routes', 'waypoints', 'markers'].forEach((k) => {
      const on = layerState[k].visible;
      if (on && !this.map.hasLayer(g[k])) this.map.addLayer(g[k]);
      if (!on && this.map.hasLayer(g[k])) this.map.removeLayer(g[k]);
    });
  }

  // Geocercas: círculo o polígono rojo semitransparente (la opacidad viene del slider) con etiqueta fija en el centro.
  renderGeofences() {
    const L = this.L;
    const st = layerState.geofences;
    store.list('geofence').forEach((gf) => {
      const opts = { color: GEOFENCE_COLOR, weight: 1, opacity: Math.min(1, st.opacity + 0.35), fillColor: GEOFENCE_COLOR, fillOpacity: st.opacity, pane: 'gfPane' };
      const shape = gf.shape === 'circle' ? L.circle([gf.lat, gf.lng], { ...opts, radius: gf.radius }) : L.polygon(gf.latlngs, opts);
      // esc() evita inyectar HTML si el nombre viene de un archivo importado o de una BD.
      shape.bindTooltip(`<i></i>[Área Restringida ${esc(gf.name)} - ${esc(gf.description || 'No Volar')}]`, { permanent: true, direction: 'center', className: 'gf-label', interactive: false });
      shape.on('click', () => { if (this.mode === 'select') bus.emit('select', { type: 'geofence', id: gf.id }); });
      this.groups.geofences.addLayer(shape);
    });
  }

  // Rutas: polilínea verde (ámbar punteada si cruza una geocerca). Se añade una segunda línea invisible y
  // más gruesa (16 px) que sirve de "zona de clic" para que la ruta sea fácil de seleccionar.
  renderRoutes() {
    const L = this.L;
    const st = layerState.routes;
    store.list('route').forEach((r) => {
      const s = store.routeStats(r);
      if (s.latlngs.length < 2) return;
      const conflict = store.conflictsFor(r).length > 0;
      const sel = this.selected.has(`route:${r.id}`);
      this.groups.routes.addLayer(L.polyline(s.latlngs, {
        color: conflict ? WARN_COLOR : ROUTE_COLOR, weight: sel ? 5 : 3, opacity: st.opacity, dashArray: conflict ? '8 6' : null, pane: 'routePane', interactive: false,
      }));
      const hit = L.polyline(s.latlngs, { color: '#000', weight: 16, opacity: 0, pane: 'routePane' });
      hit.on('click', () => {
        if (this.mode !== 'select') return;
        bus.emit('select', { type: 'route', id: r.id });
        bus.emit('profile:open', { routeId: r.id });
      });
      this.groups.routes.addLayer(hit);
    });
  }

  // Waypoints: punto verde con etiqueta (divIcon = HTML propio, estilos en Map.css). Se pueden arrastrar en modo "seleccionar".
  renderWaypoints() {
    const L = this.L;
    const st = layerState.waypoints;
    store.list('waypoint').forEach((w) => {
      const sel = this.selected.has(`waypoint:${w.id}`);
      const icon = L.divIcon({
        className: 'wp-icon',
        html: `<div class="wp ${sel ? 'is-selected' : ''}"><span class="wp__label">${esc(w.name)}</span><span class="wp__dot"></span></div>`,
        iconSize: [64, 34], iconAnchor: [32, 28],
      });
      const m = L.marker([w.lat, w.lng], { icon, draggable: this.mode === 'select', opacity: st.opacity, keyboard: false });
      m.on('click', () => this.onWaypointClick(w));
      // Al soltar el waypoint se guarda la nueva posición; terrainSync recalculará su elevación de terreno.
      m.on('dragend', () => {
        const p = m.getLatLng();
        store.update('waypoint', w.id, { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) });
      });
      this.groups.waypoints.addLayer(m);
    });
  }

  // Marcadores de interés: pin azul con etiqueta (SVG inline). También se arrastran en modo "seleccionar".
  renderMarkers() {
    const L = this.L;
    const st = layerState.markers;
    store.list('marker').forEach((mk) => {
      const sel = this.selected.has(`marker:${mk.id}`);
      const icon = L.divIcon({
        className: 'mk-icon',
        html: `<div class="mk ${sel ? 'is-selected' : ''}"><svg width="26" height="32" viewBox="0 0 26 32"><path d="M13 31S2 20 2 12a11 11 0 0 1 22 0c0 8-11 19-11 19Z" fill="#5568ff" stroke="#fff" stroke-width="2"/><circle cx="13" cy="12" r="4" fill="#fff"/></svg><span class="mk__label">${esc(mk.name)}</span></div>`,
        iconSize: [26, 32], iconAnchor: [13, 31],
      });
      const m = L.marker([mk.lat, mk.lng], { icon, draggable: this.mode === 'select', opacity: st.opacity, keyboard: false });
      m.on('click', () => { if (this.mode === 'select') bus.emit('select', { type: 'marker', id: mk.id }); });
      m.on('dragend', () => { const p = m.getLatLng(); store.update('marker', mk.id, { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }); });
      this.groups.markers.addLayer(m);
    });
  }

  // Aviones de demostración (datos estáticos: no dependen del planificador ni de una API).
  renderFlights() {
    const L = this.L;
    const group = this.groups.flights;
    group.clearLayers();
    SAMPLE_FLIGHTS.forEach((flight) => {
      const marker = L.marker([flight.lat, flight.lng], { icon: createPlaneIcon(flight.heading), keyboard: false, zIndexOffset: 1000 });
      marker.bindTooltip(
        `<strong>${esc(flight.name)}</strong><br>Origen: ${esc(flight.origin)}<br>Destino: ${esc(flight.destination)}<br><small>Vuelo de demostración</small>`,
        { direction: 'top', offset: [0, -12], className: 'plane-tooltip' },
      );
      group.addLayer(marker);
    });
  }

  /* ---------------- interacción / dibujo ---------------- */
  // Cambia el modo de dibujo (lo pide la barra de herramientas por el bus). Cancela cualquier borrador pendiente.
  setMode(mode) {
    this.cancelDraft();
    this.mode = mode;
    // cursor en cruz mientras se dibuja
    this.root.classList.toggle('is-drawing', mode !== 'select');
    bus.emit('mode:changed', { mode });
    this.render();
  }

  // Descarta el borrador. Si era una ruta sin terminar, borra también los waypoints que se crearon solo para ella.
  cancelDraft() {
    if (this.draft?.type === 'route') {
      // elimina waypoints creados solo para la ruta cancelada
      const toRemove = this.draft.created.filter((id) => !store.data.routes.some((r) => r.waypointIds.includes(id)));
      this.draft = null;
      toRemove.forEach((id) => store.remove('waypoint', id));
    }
    this.draft = null;
    this.cursor = null;
    this.groups.draft.clearLayers();
    bus.emit('draft:change', { count: 0 });
  }

  // Clic en un waypoint: en modo "ruta" lo agrega a la ruta en construcción; en otro caso lo selecciona.
  onWaypointClick(w) {
    if (this.mode === 'route') { this.appendDraft(w.id); return; }
    bus.emit('select', { type: 'waypoint', id: w.id });
  }

  // Clic en el mapa vacío: qué ocurre depende del modo activo.
  onMapClick(e) {
    const { lat, lng } = e.latlng;
    // 6 decimales ≈ 0.1 m, suficiente y evita números enormes
    const r6 = (v) => +v.toFixed(6);
    this.groups.search.clearLayers();

    if (this.mode === 'waypoint') {
      // Crea un waypoint (con altura AGL por defecto) y lo selecciona para mostrar su tarjeta.
      const w = store.addWaypoint(r6(lat), r6(lng));
      bus.emit('select', { type: 'waypoint', id: w.id });
    } else if (this.mode === 'route') {
      // Cada clic en el mapa crea un waypoint nuevo y lo agrega a la ruta en construcción.
      if (!this.draft) this.draft = { type: 'route', ids: [], created: [] };
      const w = store.addWaypoint(r6(lat), r6(lng));
      this.draft.created.push(w.id);
      this.appendDraft(w.id);
    } else if (this.mode === 'geofence') {
      // Geocerca circular en dos clics: 1º = centro, 2º = punto del borde (define el radio).
      if (!this.draft) {
        this.draft = { type: 'geofence', center: e.latlng };
      } else {
        // radio mínimo 200 m
        const radius = Math.max(200, Math.round(this.map.distance(this.draft.center, e.latlng)));
        const c = this.draft.center;
        this.draft = null;
        this.groups.draft.clearLayers();
        const g = store.addGeofence({ shape: 'circle', lat: r6(c.lat), lng: r6(c.lng), radius });
        // se enciende la capa para que se vea lo recién creado
        if (!layerState.geofences.visible) setLayer('geofences', { visible: true });
        bus.emit('select', { type: 'geofence', id: g.id });
      }
    } else if (this.mode === 'marker') {
      const m = store.addMarker(r6(lat), r6(lng));
      if (!layerState.markers.visible) setLayer('markers', { visible: true });
      bus.emit('select', { type: 'marker', id: m.id });
    }
  }

  // Mientras hay un borrador, redibuja la línea/círculo guía siguiendo al mouse.
  onMouseMove(e) {
    if (!this.draft) return;
    this.cursor = e.latlng;
    this.drawDraft();
  }

  // Agrega un waypoint (por id) a la ruta en construcción, evitando repetir el último.
  appendDraft(id) {
    if (!this.draft) this.draft = { type: 'route', ids: [], created: [] };
    if (this.draft.ids[this.draft.ids.length - 1] === id) return;
    this.draft.ids.push(id);
    this.drawDraft();
  }

  // Dibuja el borrador: ruta = línea punteada por los waypoints elegidos + guía hasta el mouse;
  // geocerca = círculo punteado cuyo radio llega hasta el mouse.
  drawDraft() {
    const L = this.L;
    const g = this.groups.draft;
    g.clearLayers();
    if (!this.draft) return;
    if (this.draft.type === 'route') {
      const pts = this.draft.ids.map((id) => store.get('waypoint', id)).filter(Boolean).map((w) => [w.lat, w.lng]);
      if (pts.length) {
        g.addLayer(L.polyline(pts, { color: ROUTE_COLOR, weight: 3, dashArray: '6 6', interactive: false }));
        if (this.cursor) g.addLayer(L.polyline([pts[pts.length - 1], [this.cursor.lat, this.cursor.lng]], { color: ROUTE_COLOR, weight: 2, opacity: 0.6, dashArray: '2 8', interactive: false }));
      }
      // la barra de herramientas usa este aviso para mostrar el botón "Finalizar ruta"
      bus.emit('draft:change', { count: this.draft.ids.length });
    } else if (this.draft.type === 'geofence' && this.cursor) {
      const radius = this.map.distance(this.draft.center, this.cursor);
      g.addLayer(L.circle(this.draft.center, { radius, color: GEOFENCE_COLOR, weight: 1.5, dashArray: '6 4', fillColor: GEOFENCE_COLOR, fillOpacity: 0.2, interactive: false }));
    }
  }

  // Confirma la ruta en construcción: la guarda en el store, abre su tarjeta y su perfil de elevación,
  // y avisa si cruza alguna geocerca.
  finishRoute() {
    if (this.mode !== 'route' || !this.draft || this.draft.ids.length < 2) {
      bus.emit('toast', { message: 'Selecciona al menos 2 waypoints para crear la ruta.', type: 'warning' });
      return;
    }
    const ids = this.draft.ids;
    // importante: se anula ANTES de setMode para que cancelDraft no borre los waypoints
    this.draft = null;
    const route = store.addRoute(ids);
    this.setMode('select');
    bus.emit('select', { type: 'route', id: route.id });
    bus.emit('profile:open', { routeId: route.id });
    const conflicts = store.conflictsFor(route);
    if (conflicts.length) bus.emit('toast', { message: `Atención: la ruta ${route.name} cruza ${conflicts.map((c) => c.name).join(', ')}.`, type: 'warning', duration: 7000 });
    analyzeRoute(route); // consulta al backend (asíncrono: no bloquea la interfaz)
  }

  // Dibuja la respuesta GeoJSON del backend (línea azul punteada; ámbar si cruza geocercas) y avisa de los cruces.
  // Las geocercas que evalúa el backend son las de la base de datos, no las dibujadas en pantalla.
  showAnalysis({ routeId, geojson }) {
    const route = store.get('route', routeId);
    if (!route) return; // la ruta se borró mientras el backend respondía
    this.groups.analysis.clearLayers();
    this.analysisRouteId = routeId;
    this.groups.analysis.addLayer(this.L.geoJSON(geojson, {
      pane: 'routePane', interactive: false,
      style: (f) => ({ color: f.properties?.hasConflicts ? WARN_COLOR : ANALYSIS_COLOR, weight: 4, opacity: 0.9, dashArray: '2 8' }),
    }));
    const p = geojson.features?.find((f) => f.properties?.kind === 'analyzed_route')?.properties;
    if (!p) return;
    bus.emit('toast', p.hasConflicts
        ? { message: `Backend: ${route.name} cruza ${p.conflicts.map((c) => c.nombre).join(', ')}.`, type: 'warning', duration: 9000 }
        : { message: `Backend: ${route.name} sin conflictos · ${p.distanceKm} km · ~${p.estimatedMinutes} min.`, type: 'success' });
  }

  // Descarga las zonas aéreas de la base de datos y las dibuja. Si el backend no responde, avisa y el mapa sigue funcionando.
  async loadZones() {
    try {
      this.zones = await loadGeofences();
      this.renderZones();
    } catch (err) {
      bus.emit('toast', { message: `No se pudieron cargar las zonas aéreas: ${err.message}`, type: 'warning', duration: 7000 });
    }
  }

  // Dibuja todas las zonas con color por tipo (azul CTR / rojo militar / fucsia seguridad) y una leyenda.
  renderZones() {
    const L = this.L;
    const g = this.groups.zones;
    const st = layerState.zones;
    g.clearLayers();
    if (!st.visible || !this.zones?.length) {
      this.map.removeLayer(g);
      this.legend?.remove();
      return;
    }
    if (!this.map.hasLayer(g)) this.map.addLayer(g);
    this.zones.forEach((z) => {
      const kind = zoneKind(z._id);
      const style = { color: kind.color, weight: 1.5, opacity: Math.min(1, st.opacity + 0.4), fillColor: kind.color, fillOpacity: st.opacity, pane: 'gfPane' };
      let shape = null;
      if (z.forma === 'circulo') shape = L.circle([z.centro.coordinates[1], z.centro.coordinates[0]], { ...style, radius: z.radio_m });
      else if (z.forma === 'poligono') shape = L.polygon(z.area.coordinates[0].map(([lng, lat]) => [lat, lng]), style);
      if (shape) g.addLayer(shape.bindTooltip(`<b>${esc(z.nombre)}</b><br>${kind.label}`, { sticky: true }));
    });
    if (!this.legend) {
      this.legend = L.control({ position: 'bottomleft' });
      this.legend.onAdd = () => {
        const box = L.DomUtil.create('div', 'zone-legend');
        box.innerHTML = Object.values(ZONE_KINDS).map((k) => `<span><i style="background:${k.color}"></i>${k.label}</span>`).join('');
        return box;
      };
    }
    this.legend.addTo(this.map);
  }

  // Dibuja el resultado del planificador: la línea de la ruta, sus paradas y, en ámbar, las geocercas con alerta.
  showPlan({ resultado, nodos = [], geocercas = [] }) {
    if (this.flight?.params.source?.type === 'plan') this.stopFlight(); // la ruta cambió: el avión anterior ya no aplica
    const L = this.L;
    const g = this.groups.plan;
    g.clearLayers();
    geocercas.forEach((gc) => {
      const style = { color: WARN_COLOR, weight: 2, fillColor: WARN_COLOR, fillOpacity: 0.18, pane: 'gfPane' };
      let shape = null;
      if (gc.forma === 'circulo') shape = L.circle([gc.centro.coordinates[1], gc.centro.coordinates[0]], { ...style, radius: gc.radio_m });
      else if (gc.forma === 'poligono') shape = L.polygon(gc.area.coordinates[0].map(([lng, lat]) => [lat, lng]), style);
      if (shape) g.addLayer(shape.bindTooltip(gc.nombre, { sticky: true }));
    });
    const line = L.polyline(resultado.coordenadas_simplificadas, { color: PLAN_COLOR, weight: 4, opacity: 0.95, pane: 'routePane' });
    g.addLayer(line);
    nodos.forEach((n, i) => {
      const extremo = i === 0 || i === nodos.length - 1; // origen y destino llevan etiqueta fija
      g.addLayer(L.circleMarker([n.lat, n.lng], { radius: extremo ? 6 : 4, color: PLAN_COLOR, weight: 2, fillColor: '#fff', fillOpacity: 1, pane: 'routePane' })
          .bindTooltip(n.nombre, { permanent: extremo, direction: 'top' }));
    });
    this.map.fitBounds(line.getBounds().pad(0.25));
  }

  /* ---------------- animación del avión ---------------- */
  // Hace viajar un avión por una ruta: params = { latlngs: [[lat,lng],...], label, source: { type: 'plan' | 'route', id? } }.
  // Solo hay un vuelo a la vez. Deja una estela blanca punteada con lo ya recorrido y mantiene al avión a la vista.
  startFlight(params) {
    let track;
    try { track = buildTrack(params.latlngs); } catch (err) { bus.emit('toast', { message: err.message, type: 'warning' }); return; }
    this.stopFlight();
    const L = this.L;
    const g = this.groups.flight;
    const trail = L.polyline([track.pts[0]], { color: '#ffffff', weight: 3, opacity: 0.9, dashArray: '1 7', pane: 'routePane' }).addTo(g);
    const plane = L.marker(track.pts[0], { icon: createPlaneIcon(0, 'live'), keyboard: false, interactive: false, zIndexOffset: 2000 }).addTo(g);
    const flight = { params, track, plane, trail, last: null, sim: null };
    flight.sim = new FlightSim(track, {
      onFrame: (f) => {
        flight.last = f;
        plane.setLatLng([f.lat, f.lng]);
        const icon = plane.getElement()?.querySelector('.plane-icon');
        if (icon) icon.style.transform = `rotate(${f.heading}deg)`; // el ícono se gira hacia donde va
        trail.setLatLngs(pathUpTo(track, f.km));
        if (!this.map.getBounds().pad(-0.1).contains([f.lat, f.lng])) this.map.panTo([f.lat, f.lng], { animate: true, duration: 0.4 });
        this.emitFlight();
      },
      onEnd: () => this.emitFlight(),
    });
    this.flight = flight;
    this.map.fitBounds(L.latLngBounds(track.pts).pad(0.25)); // encuadra toda la ruta antes de despegar
    flight.sim.start();
  }

  // Avisa a FlightControl del estado del vuelo (progreso, tiempo restante, pausa, velocidad).
  emitFlight() {
    const f = this.flight;
    if (!f) return;
    const km = f.last?.km ?? 0;
    bus.emit('flight:progress', {
      active: true, label: f.params.label, km, totalKm: f.track.total, progress: f.last?.progress ?? 0,
      remainingMin: flightMinutes(f.track.total - km), totalMin: flightMinutes(f.track.total),
      paused: f.sim.paused, mult: f.sim.mult, done: km >= f.track.total,
    });
  }

  stopFlight() {
    if (!this.flight) return;
    this.flight.sim.stop();
    this.groups.flight.clearLayers();
    this.flight = null;
    bus.emit('flight:progress', { active: false });
  }

  /* ---------------- navegación ---------------- */
  // Vuela a una coordenada (lo usan la búsqueda y la lista lateral). Con `label` deja un punto azul con ese texto.
  flyTo({ lat, lng, zoom = 12, label }) {
    this.groups.search.clearLayers();
    this.map.flyTo([lat, lng], zoom, { duration: 0.8 });
    if (label) {
      const m = this.L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#5568ff', fillOpacity: 1 });
      m.bindTooltip(esc(label), { permanent: true, direction: 'top', offset: [0, -8], className: 'search-label' });
      this.groups.search.addLayer(m);
    }
  }

  // Encuadra el mapa para que quepan todos los elementos del proyecto (incluye el área de cada geocerca).
  fitAll() {
    const pts = [];
    store.list('waypoint').forEach((w) => pts.push([w.lat, w.lng]));
    store.list('marker').forEach((m) => pts.push([m.lat, m.lng]));
    store.list('geofence').forEach((g) => {
      if (g.shape === 'circle') {
        // Convierte el radio (m) a grados para tener dos esquinas opuestas del círculo.
        const dLat = g.radius / 110540;
        const dLng = g.radius / (111320 * Math.cos((g.lat * Math.PI) / 180));
        pts.push([g.lat + dLat, g.lng + dLng], [g.lat - dLat, g.lng - dLng]);
      } else g.latlngs.forEach((p) => pts.push(p));
    });
    if (pts.length) this.map.fitBounds(pts, { padding: [60, 60], maxZoom: 13 });
  }

  /* ---------------- imagen satelital (NASA GIBS) ---------------- */
  // Crea/quita la capa satelital según el estado en layerState y el producto elegido (js/services/satellite.js).
  // Siempre retira primero la capa anterior para que al cambiar de producto no queden capas superpuestas.
  syncSatellite() {
    const st = layerState.satellite;
    if (this.sat) { this.map.removeLayer(this.sat); this.sat = null; }
    if (!st.visible) return;
    const p = SAT_PRODUCTS.find((x) => x.id === satState.product) || SAT_PRODUCTS[0];
    let errors = 0;
    this.sat = this.L.tileLayer(satUrl(p), {
      opacity: st.opacity, pane: 'satPane', maxNativeZoom: p.level, maxZoom: 19, attribution: 'Imagen &copy; NASA GIBS / NOAA GOES',
    });
    // Si fallan varios tiles seguidos (capa renombrada o servicio caído) se avisa una sola vez.
    this.sat.on('tileerror', () => {
      errors++;
      if (errors === 6) bus.emit('toast', { message: `La capa satelital "${p.label}" no está disponible ahora. Prueba otro producto.`, type: 'error' });
    });
    this.sat.addTo(this.map);
  }
}
