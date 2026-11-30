/**
 * BUS DE EVENTOS — canal de comunicación entre componentes.
 *
 * Los componentes NO se llaman entre sí: uno emite un evento (bus.emit) y los demás que les interese lo
 * escuchan (bus.on). Así cada componente es independiente y se puede cambiar o reemplazar sin romper otros.
 *
 * CATÁLOGO DE EVENTOS (nombre -> datos que lleva -> quién lo emite)
 *   store:change      {kind, action, id}  Cambió algún dato del proyecto (action: add|update|remove|terrain|import|reset)  [store]
 *   layers:change     {id, visible, opacity}  Se encendió/apagó o cambió la opacidad de una capa  [layerState.setLayer]
 *   select            {type, id}  Se seleccionó un elemento (type: waypoint|route|geofence|marker)  [mapa, listas, búsqueda]
 *   deselect          {type, id}  Se cerró la tarjeta de un elemento  [InfoCards]
 *   profile:open      {routeId}  Mostrar el perfil de elevación de una ruta  [mapa, InfoCards]
 *   map:flyTo         {lat, lng, zoom, label}  Mover el mapa a una coordenada  [Header, WaypointsList]
 *   map:fitAll        (sin datos)  Encuadrar todo el proyecto  [geojsonIO]
 *   mode:request      {mode}  Pedir cambio de modo de dibujo (select|waypoint|route|geofence|marker)  [DrawToolbar]
 *   mode:changed      {mode}  El mapa ya cambió de modo  [Map]
 *   draft:change      {count}  Cantidad de waypoints de la ruta en construcción  [Map]
 *   route:finish      (sin datos)  Confirmar la ruta en construcción  [DrawToolbar]
 *   basemap:set       {id}  Cambiar mapa base (dark|satellite)  [CardControl]
 *   satellite:product {id}  Cambiar producto de imagen satelital  [WeatherPanel]
 *   sidebar:toggle    (sin datos)  Pedir abrir/cerrar el panel lateral  [LayerManager]
 *   sidebar:toggled   {collapsed}  El panel lateral terminó de abrir/cerrar  [Sidebar]
 *   units:change      {unit}  Cambió la unidad de alturas (m|ft)  [units.setUnit]
 *   modal:edit        {type, id}  Abrir el formulario de edición  [InfoCards]
 *   modal:confirm     {title, message, confirmLabel, onConfirm}  Abrir diálogo de confirmación  [InfoCards]
 *   db:status         {state, detail}  Estado de la base de datos: connecting|online|saving|offline  [dbSync → Header]
 *   flight:start      {latlngs, label, source}  Iniciar la animación del avión  [Planner/InfoCards → Map]
 *   flight:pause|resume|speed|restart|stop  Controlar la animación (speed trae {mult})  [FlightControl → Map]
 *   flight:progress   {active, label, km, totalKm, progress, remainingMin, paused, mult, done}  [Map → FlightControl]
 *   plan:result       {resultado, nodos, geocercas}  Ruta calculada por el motor de Python (vía PHP)  [Planner → Map]
 *   plan:clear        (sin datos)  Quitar del mapa la ruta planificada  [Planner → Map]
 *   analysis:result   {routeId, geojson}  Respuesta del backend al analizar una ruta (GeoJSON)  [routeApi → Map]
 *   toast             {message, type, duration}  Mostrar aviso temporal (info|success|warning|error)  [cualquiera]
 *
 * Para agregar un evento nuevo basta con emitirlo y escucharlo; documéntalo en esta lista.
 */
// Implementación mínima de publicar/suscribir (pub/sub).
export class EventBus {
  // handlers: { 'nombre-del-evento': Set de funciones suscritas }
  constructor() { this.handlers = {}; }
  // Suscribe `fn` al evento. Devuelve una función para cancelar la suscripción.
  on(event, fn) {
    (this.handlers[event] ??= new Set()).add(fn);
    return () => this.handlers[event].delete(fn);
  }
  // Publica el evento: ejecuta cada función suscrita. Si una falla, se registra en consola y las demás siguen.
  emit(event, payload) {
    this.handlers[event]?.forEach((fn) => {
      try { fn(payload); } catch (err) { console.error(`[bus] error en "${event}"`, err); }
    });
  }
}

// Instancia única compartida por toda la aplicación.
export const bus = new EventBus();
