# Aero-GIS Interactivo

Plataforma Web GIS para **gestión de rutas aéreas (aviones) y monitoreo meteorológico**, desarrollada para el CIO (Centro de Investigaciones en Óptica).
Hecha con **Leaflet + JavaScript moderno (ES Modules), sin framework y sin proceso de build**. No requiere ninguna API key.

> Este documento tiene una sección para cada persona que continuará el proyecto:
> **[A. Front-end](#a-para-quien-continúa-el-front-end)** · **[B. Algoritmos](#b-para-quien-integra-algoritmos)** · **[C. Base de datos / backend](#c-para-quien-conecta-la-base-de-datos)**.
> Antes, lee la sección 1 y 2 (las dos son comunes).

---

## 1. Ejecutar

Los módulos ES **no funcionan abriendo el archivo con doble clic** (`file://`); necesitan un servidor HTTP cualquiera:

```bash
cd src
npx serve .
```

- **Inicio de sesión:** hoy es **simulado** (acepta cualquier correo válido y contraseña de 6+ caracteres). Ver [sección C.4](#c4-autenticación).
- Requiere internet para: librería Leaflet (unpkg), tipografía Poppins (Google Fonts), mapas base (Esri), imagen satelital (NASA GIBS), viento/elevación (Open-Meteo) y búsqueda de lugares (Nominatim).

## 2. Conceptos que todos deben conocer

### 2.1 Modelo de datos (4 entidades)

Todas las **alturas se guardan en PIES** (`altFt`, `terrainFt`); los **radios en metros**; las **distancias en km**. La unidad que ve el usuario (metros por defecto, o pies) solo se aplica al *mostrar* y al *leer lo que escribe el usuario* (`js/core/units.js`). Así, algoritmos y base de datos trabajan siempre con una sola unidad.

```jsonc
// waypoint
{ "id": "wp1", "name": "WP-01", "lat": 21.8824, "lng": -102.2961,
  "altMode": "agl",          // "agl" = altura SOBRE EL SUELO · "msl" = altitud fija sobre el nivel del mar
  "altFt": 1000,             // si agl: pies sobre el terreno; si msl: pies sobre el nivel del mar
  "terrainFt": 6120,         // (opcional) elevación del terreno en ese punto; la calcula la app (Open-Meteo)
  "terrainKey": "21.88240,-102.29610" }   // (opcional) posición para la que se calculó terrainFt

// route  — el orden de waypointIds ES el orden de vuelo
{ "id": "r1", "name": "ALPHA", "waypointIds": ["wp1", "wp2", "wp3"] }

// geofence — círculo o polígono
{ "id": "g1", "name": "CZ-05", "description": "No Volar", "shape": "circle", "lat": 22.03, "lng": -102.0, "radius": 8000 }
{ "id": "g2", "name": "CZ-01", "description": "No Volar", "shape": "polygon", "latlngs": [[21.9,-102.4],[22.0,-102.3],[21.8,-102.2]] }

// marker (punto de interés)
{ "id": "m1", "name": "Zona de Pruebas", "description": "…", "lat": 21.93, "lng": -102.2 }
```

**Altitud efectiva de un waypoint (MSL)** = `altMode === 'agl' ? terrainFt + altFt : altFt`. Se obtiene siempre con `store.mslFt(waypoint)`.
- Por defecto cada waypoint nace en **AGL, 1,000 ft (≈ 305 m)** (`DEFAULT_AGL_FT`); el usuario puede cambiarlo o fijar una altitud MSL en el modal de edición.
- `MIN_CLEARANCE_FT = 500` es la separación mínima sobre el terreno bajo la cual el perfil de elevación muestra una advertencia (ámbar), y rojo si el vuelo queda por debajo del terreno.

> ⚠ **Coordenadas:** Leaflet y todo el código interno usan `[lat, lng]`. **GeoJSON usa `[lng, lat]`**. La conversión ya está hecha en `store.toGeoJSON()` / `store.importGeoJSON()`; si escribes código nuevo, ten cuidado.

### 2.2 Arquitectura en una imagen

```
                 ┌──────────────────────────────────────────────┐
  Componentes ◄──┤  bus (EventBus): avisos entre componentes     │──► se escuchan por nombre
  (UI y mapa)    └──────────────────────────────────────────────┘
        │  leen: store.list() / store.get()          ▲
        │  escriben SOLO con: store.add* / update /  │ 'store:change' {kind, action, id}
        ▼  remove / importGeoJSON                     │
  ┌──────────────┐  save()  ┌───────────────────┐     │
  │    store     ├─────────►│ localStorage (hoy) │ ◄── aquí se conectará la BD
  │ (fuente única)│  load() │ BD / API (mañana)  │
  └──────────────┘          └───────────────────┘
```

Reglas de oro:
1. **El `store` es la única fuente de verdad.** Ningún componente guarda copias de los datos.
2. **Solo el `store` escribe datos.** Cada escritura persiste y emite `store:change`; los componentes se repintan solos.
3. **Los componentes no se llaman entre sí**: se comunican con el `bus` (catálogo en [A.4](#a4-catálogo-de-eventos-bus)).

### 2.3 Estructura del proyecto

```
aero-gis/
├── README.md
└── src/
    ├── index.html                  # contenedores raíz + carga de Leaflet, global.css y main.js
    ├── global.css                  # tokens de diseño (colores, radios, sombras, fuente) + botones/campos base
    ├── main.js                     # PUNTO DE ENTRADA: sesión, login y ensamblado de componentes
    ├── js/
    │   ├── core/                   # núcleo, sin dependencias de UI
    │   │   ├── EventBus.js         #   bus de eventos (+ catálogo de eventos documentado)
    │   │   ├── store.js            #   datos del proyecto, persistencia, rutas, geocercas, GeoJSON  ← CLAVE
    │   │   ├── geo.js              #   geometría: haversine, muestreo de rutas, intersecciones, parseo de coordenadas
    │   │   ├── units.js            #   unidad m/ft: conversión y formato
    │   │   ├── layerState.js       #   visibilidad y opacidad de cada capa
    │   │   ├── loadCSS.js  dom.js  icons.js     # utilidades de UI
    │   └── services/               # acceso a servicios EXTERNOS (se reemplazan sin tocar la UI)
    │       ├── weather.js          #   viento actual y horario (Open-Meteo)
    │       ├── elevation.js        #   elevación del terreno (Open-Meteo)
    │       ├── terrainSync.js      #   mantiene terrainFt de cada waypoint actualizado
    │       ├── satellite.js        #   productos de imagen satelital (NASA GIBS)
    │       ├── search.js           #   buscador: coordenadas / waypoint / ICAO / lugar (Nominatim)
    │       ├── geojsonIO.js        #   importar / exportar GeoJSON
    │       ├── dbSync.js           #   sincroniza el store con MongoDB vía la API (carga + write-through)   ← NUEVO
    │       ├── planApi.js          #   cliente de la API de Node y del puente PHP (catálogo, cálculo de rutas)
    │       ├── routeApi.js         #   análisis de una ruta dibujada a mano (endpoint de Node)
    │       └── flightSim.js        #   motor de la animación del avión (distancia, rumbo, posición)
    └── components/                 # un componente por carpeta: <Nombre>.js + <Nombre>.css
        ├── login/  header/  sidebar/  layer-manager/  weather-panel/  waypoints-list/
        ├── map/  card-control/  draw-toolbar/  info-cards/  elevation-profile/  modal/  toast/
        └── planner/  flight/        # planificador origen→destino y controles del avión
```

---

## A. Para quien continúa el front-end

### A.1 Patrón de un componente
Cada componente es una **clase** que recibe el elemento donde se pinta, carga su propio CSS y se conecta al `bus`/`store`:

```js
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { store } from '../../js/core/store.js';

export class MiComponente {
  constructor(root) {
    loadCSS(new URL('./MiComponente.css', import.meta.url));   // CSS propio, se carga una sola vez
    this.root = root;
    bus.on('store:change', () => this.render());               // repintar cuando cambian los datos
    this.render();
  }
  render() { this.root.innerHTML = '…'; }
}
```

### A.2 Cómo agregar…
- **Un componente nuevo:** crea `components/mi-comp/MiComp.js` y `MiComp.css`; agrega un contenedor `<div id="mi-comp-root">` en `index.html`; en `main.js` impórtalo e instáncialo dentro de `startApp()` (después de crear el mapa si depende de él).
- **Una capa nueva** (ej. otra capa del mapa): añade su id en `layerState.js`, una fila en `LAYER_ROWS` (`layer-manager/LayerManager.js`) y su `L.layerGroup`/`tileLayer` en `map/Map.js` reaccionando a `layers:change`.
- **Un producto satelital nuevo:** agrega un objeto a `SAT_PRODUCTS` en `services/satellite.js` (nombre de capa GIBS + nivel máximo de zoom).
- **Un campo nuevo en el formulario de edición:** agrégalo a `FIELDS` en `modal/Modal.js` y, si debe guardarse, a la entidad en `store.js` (y a `toGeoJSON`/`importGeoJSON`).
- **Una herramienta de dibujo nueva:** añádela a `TOOLS` en `draw-toolbar/DrawToolbar.js` y maneja el modo nuevo en `map/Map.js`.

### A.3 Convenciones
- **Todo texto que venga del usuario o de un servicio externo** y se inserte en HTML debe pasar por `esc()` (`js/core/dom.js`) para evitar inyección de HTML.
- **No escribas datos fuera del `store`.** Usa `store.addWaypoint`, `store.update(kind, id, patch)`, `store.remove(kind, id)`.
- **Alturas:** nunca muestres `altFt` directo; usa `fmtAlt(ft)` y para leer un valor del usuario `unitToFt(v)` (`units.js`). Escucha `units:change` si tu componente muestra alturas, para repintarlo.
- **Estilos:** colores, radios y sombras salen de las variables de `:root` en `global.css`; no escribas colores “a mano” en los componentes si ya existe una variable.
- **Mapa (capas de Leaflet):** el orden vertical lo controlan paneles propios: `satPane` (340) < `gfPane` (395) < `routePane` (410).
- **Orden de arranque:** en `main.js`, `#app` debe ser visible *antes* de crear el `MapView` (si no, el mapa mide 0 px de alto).
- El código no usa TypeScript ni build; cualquier editor sirve. Los comentarios del código están en español.

### A.4 Catálogo de eventos (bus)

| Evento | Datos | Lo emite | Para qué |
|---|---|---|---|
| `store:change` | `{kind, action, id}` | store | Cambió un dato (`action`: add · update · remove · terrain · import · reset) |
| `layers:change` | `{id, visible, opacity}` | layerState | Se encendió/apagó o cambió la opacidad de una capa |
| `select` / `deselect` | `{type, id}` | mapa, listas / InfoCards | Seleccionar o cerrar un elemento (`type`: waypoint · route · geofence · marker) |
| `profile:open` | `{routeId}` | mapa, InfoCards | Mostrar el perfil de elevación de una ruta |
| `map:flyTo` | `{lat, lng, zoom, label}` | Header, listas | Mover el mapa |
| `map:fitAll` | — | geojsonIO | Encuadrar todo el proyecto |
| `mode:request` / `mode:changed` | `{mode}` | DrawToolbar / Map | Pedir / confirmar modo de dibujo (select · waypoint · route · geofence · marker) |
| `draft:change` | `{count}` | Map | Waypoints de la ruta en construcción |
| `route:finish` | — | DrawToolbar | Confirmar la ruta en construcción |
| `basemap:set` | `{id}` | CardControl | Cambiar el mapa base |
| `satellite:product` | `{id}` | WeatherPanel | Cambiar el producto satelital |
| `sidebar:toggle` / `sidebar:toggled` | — / `{collapsed}` | LayerManager / Sidebar | Abrir-cerrar el panel lateral |
| `units:change` | `{unit}` | units.setUnit | Cambió m ↔ ft |
| `modal:edit` | `{type, id}` | InfoCards | Abrir formulario de edición |
| `modal:confirm` | `{title, message, confirmLabel, onConfirm}` | InfoCards | Diálogo de confirmación |
| `db:status` | `{state, detail}` | dbSync | Estado de la base de datos (connecting · online · saving · offline) → indicador BD del Header |
| `plan:result` / `plan:clear` | `{resultado, nodos, geocercas}` / — | Planner | Dibujar / quitar la ruta calculada por el motor de Python |
| `analysis:result` | `{routeId, geojson}` | routeApi | Respuesta del análisis de una ruta dibujada a mano |
| `flight:start` | `{latlngs, label, source}` | Planner, InfoCards | Iniciar la animación del avión por una ruta |
| `flight:pause` · `flight:resume` · `flight:speed` · `flight:restart` · `flight:stop` | `{mult}` en `speed` | FlightControl | Controlar la animación |
| `flight:progress` | `{active, label, km, totalKm, progress, remainingMin, paused, mult, done}` | Map | Estado del vuelo → FlightControl |
| `toast` | `{message, type, duration}` | cualquiera | Aviso temporal (info · success · warning · error) |

La lista también está comentada en `js/core/EventBus.js`; **si agregas un evento, documéntalo ahí y aquí.**

### A.5 Diseño
Los tokens (color primario `#5568ff`, éxito `#4cc03c`, ruta `#4cd13b`, peligro, radios, sombras, `--header-h: 44px`, `--sidebar-w: 300px`) vienen de las capturas de Figma y están en `global.css`. La tipografía es Poppins.

---

## B. Para quien integra algoritmos

Todo cálculo debe leer los datos del **`store`** (`js/core/store.js`) y, si produce cambios, escribirlos con sus métodos para que el mapa se actualice solo.

### B.1 API del store que necesitarás

| Método | Qué hace |
|---|---|
| `store.list('waypoint' \| 'route' \| 'geofence' \| 'marker')` | Arreglo de entidades de ese tipo |
| `store.get(kind, id)` | Una entidad por id |
| `store.mslFt(waypoint)` | Altitud efectiva sobre el nivel del mar, en pies |
| `store.routeStats(route)` | `{ pts, latlngs, names, distanceKm, maxAltFt, mid }` — waypoints ordenados, coordenadas `[lat,lng]`, distancia total (km), altitud MSL máxima (ft) y punto medio |
| `store.conflictsFor(route)` | Geocercas que cruza la ruta **(solo en planta, NO considera altitud)** |
| `store.addWaypoint(lat, lng, opts)` · `addRoute(waypointIds, name)` · `addGeofence(opts)` · `addMarker(lat, lng, opts)` | Crear entidades (emiten `store:change`) |
| `store.update(kind, id, patch)` · `store.remove(kind, id)` | Modificar / borrar |
| `store.toGeoJSON()` · `store.importGeoJSON(geojson, { replace })` | Exportar / importar todo el proyecto |

Ejemplo — un planificador que propone una ruta nueva:

```js
import { store } from './js/core/store.js';

const a = store.addWaypoint(21.88, -102.29);              // nace en AGL 1000 ft
const b = store.addWaypoint(21.99, -102.13, { altMode: 'msl', altFt: 9000 });
const r = store.addRoute([a.id, b.id], 'PLAN-1');         // el mapa la dibuja sola
console.log(store.routeStats(r).distanceKm, store.conflictsFor(r));
```

### B.2 Utilidades geométricas (`js/core/geo.js`)
`haversineKm(a,b)` · `pathDistanceKm(latlngs)` · `cumulativeKm(latlngs)` · `samplePath(latlngs, n)` (puntos equiespaciados sobre la ruta) · `segmentHitsCircle(a,b,centro,radioM)` · `pointInPolygon(pt, poly)` · `parseCoordinates(texto)` · `compass(grados)`. Todas usan `[lat, lng]`.

### B.3 Puntos de extensión recomendados
1. **Validación de ruta contra geocercas con altitud/horario:** modifica `store.conflictsFor(route)`. Hoy solo revisa intersección en planta (círculo: algún tramo toca el círculo; polígono: algún *vértice* de la ruta cae dentro — aproximación, no revisa que un tramo atraviese el polígono entre vértices).
2. **Separación con el terreno:** hoy el perfil (`components/elevation-profile/`) muestrea la ruta con 36 puntos y compara con `MIN_CLEARANCE_FT`. Para un análisis más fino sube el número de muestras o reemplaza la fuente de elevación (`services/elevation.js`: recibe `[{lat,lng}]` y devuelve pies).
3. **Planificador/optimizador de rutas:** puede vivir en `js/services/planner.js` (nuevo) devolviendo waypoints/rutas, y una acción en la UI (ej. un botón en `draw-toolbar`) que las inserte con `store.add*`. Si corre en un servidor, haz que reciba/entregue **GeoJSON** (`store.toGeoJSON()` / `importGeoJSON`) y no necesitará conocer el resto del código.
4. **Otra fuente meteorológica** (modelo propio, SMN, METAR/TAF): reemplaza `fetchPoint` y `fetchHourly` en `services/weather.js` conservando la forma de la respuesta (`{windKt, dir, dirDeg, text, …}` y `{times, kt, dir}`).

### B.4 Contrato GeoJSON (intercambio con algoritmos)
`store.toGeoJSON()` entrega una `FeatureCollection`; el tipo de cada elemento está en `properties.kind`:

| `kind` | Geometría | `properties` |
|---|---|---|
| `waypoint` | `Point [lng, lat]` | `name, altMode, altFt, terrainFt` |
| `route` | `LineString` (en orden de vuelo) | `name, waypoints[] (nombres), distanceKm` |
| `geofence` (círculo) | `Point` (centro) | `shape:"circle", name, description, radius` (**metros**) |
| `geofence` (polígono) | `Polygon` (anillo cerrado) | `shape:"polygon", name, description` |
| `marker` | `Point` | `name, description` |

Notas: las unidades son las mismas que el modelo (alturas en **pies**, radio en **metros**, distancia en **km**). El GeoJSON **no incluye los `id` internos**: las rutas referencian sus waypoints por *nombre* (`properties.waypoints`); al importar se generan ids nuevos y los nombres repetidos se vuelven únicos.

---

## C. Base de datos (implementada: store → dbSync → API Node → MongoDB)

### C.1 Cómo funciona
El `store` sigue siendo la única fuente de datos para la interfaz (los componentes no saben que existe una base). Lo nuevo es **`js/services/dbSync.js`**, que se arranca en `main.js` con `startDbSync()`:

1. **Al abrir la app** descarga de la API (`GET /api/<colección>?fuente=manual`) lo dibujado a mano de las 4 colecciones y lo carga con `store.hydrate()`. El panel *Elementos del proyecto* y el mapa muestran entonces lo que hay en MongoDB.
2. **Después de cada cambio** (`store:change`, con 300 ms de espera para agrupar cambios) compara el store con la última copia conocida del servidor y envía **solo la diferencia**: `POST` (nuevo), `PATCH` (editado) o `DELETE` (borrado). El orden respeta las dependencias: waypoints antes que las rutas que los usan, y rutas antes de borrar sus waypoints.
3. **Sin conexión**: el trabajo continúa en `localStorage` y se reintenta cada 10 s; al reconectar se sincroniza lo pendiente. El indicador **BD** del encabezado muestra el estado (verde / ámbar / rojo, evento `db:status`).

Reglas de la primera carga: un navegador que nunca sincronizó entrega lo suyo a la base si esta está vacía (migración); si la base ya tiene datos, **la base manda**. Un navegador que ya sincronizó sube lo creado sin conexión y descarta lo que otro borró en el servidor.

### C.2 Cómo se guardan los datos (frontend → colección de MongoDB)

| Entidad del store | Colección | Campos que se guardan |
|---|---|---|
| waypoint | `waypoints` | `_id, nombre, lat, lng, ubicacion` (GeoJSON `[lng,lat]`), `altMode, altFt`, `fuente: "manual"` |
| route | `rutas` | `_id, nombre, origen, destino` (primero y último), `waypoints: [{position, waypoint_id}]` (la ruta completa), `fuente` |
| geofence | `geocercas` | `_id, nombre, descripcion, forma` (`circulo` con `centro`+`radio_m` / `poligono` con `area`), `tipo: "restringida"`, `fuente` |
| marker | `marcadores` | `_id, nombre, descripcion, lat, lng, ubicacion`, `fuente` |

- **El id del frontend ES el `_id` del documento** y se genera con el formato de la base: `WPT-USR-…`, `RUT-USR-…`, `GEO-RES-…`, `MRK-USR-…` (`store.uid`).
- **`fuente: "manual"`** distingue lo dibujado en el mapa de la red de navegación base (datos del equipo). Lo manual **no entra a la red del motor de Python** (un waypoint de prueba no debe volverse parada de las rutas calculadas), salvo las geocercas `GEO-RES-`, que el motor evita como zonas "No Volar".
- Lo que **no** se guarda: `terrainFt`/`terrainKey` (caché que la app recalcula).
- Los adaptadores `toDb` / `fromDb` (arriba de `dbSync.js`) son el único lugar que conoce los nombres de campo de la base.

### C.3 API usada
```
GET    /api/{waypoints|rutas|geocercas|marcadores}?fuente=manual&limit=500&skip=0
POST   /api/{coleccion}          PATCH /api/{coleccion}/:id          DELETE /api/{coleccion}/:id
```
La URL base está en `PLAN_API.NODE_API` (`js/services/planApi.js`). El backend (carpeta `backend/`) valida cada documento y protege los datos base.

### C.4 Autenticación
El login (`components/login/LoginForm.js`) es **simulado**: no consulta ningún servidor. Para conectar el real:
1. En `LoginForm.submit()` llama a tu API (o proveedor de identidad) con correo/contraseña y ejecuta `onSuccess({ name, email, remember })` **solo si responde bien**; muestra los errores con `setError()`.
2. En `main.js`, `readSession()/saveSession()/clearSession()` guardan un usuario en `localStorage`/`sessionStorage` (clave `aerogis.session`). Reemplázalo por un token/cookie emitido por el backend y valida la sesión al arrancar.
3. “Continuar con Google” y “¿Olvidaste tu contraseña?” solo muestran un aviso; hay que implementarlos en el backend.

### C.5 Servicios externos y claves del navegador

| Servicio | Uso | Archivo | Clave / límites |
|---|---|---|---|
| Esri (ArcGIS Online tiles) | Mapa base oscuro y satelital | `map/Map.js` | Sin API key (sujeto a términos de Esri) |
| NASA GIBS (GOES-Este/Oeste) | Imagen satelital con transparencia | `services/satellite.js` | Sin API key. Los nombres de capa pueden cambiar; **verificar que carguen** |
| Open-Meteo Forecast | Viento actual y horario (nudos) | `services/weather.js` | Sin key; uso no comercial gratuito, con límite de peticiones |
| Open-Meteo Elevation | Elevación del terreno | `services/elevation.js` | Sin key; máx. 100 puntos por petición |
| Nominatim (OpenStreetMap) | Búsqueda de lugares | `services/search.js` | Sin key; política de uso justo (≈ 1 petición/s); para producción, usar un geocodificador propio |
| Tabla ICAO local | Códigos de aeródromo | `services/search.js` | 10 aeródromos de ejemplo; ampliar o conectar a la BD |

Para uso en producción (tráfico real) conviene **sustituir Open-Meteo y Nominatim por servicios propios o de pago**; solo hay que cambiar la función correspondiente en `js/services/` sin tocar la UI.

### C.6 Qué guarda el navegador (localStorage / sessionStorage)

| Clave | Contenido |
|---|---|
| `aerogis.project.v1` | Todo el proyecto (se reemplaza al conectar la BD) |
| `aerogis.session` | Sesión simulada (se reemplaza al conectar autenticación) |
| `aerogis.units` | Preferencia de unidad `m` / `ft` (puede quedarse local) |

---

## Estado actual y limitaciones conocidas (honesto)

- **Login simulado**. La persistencia es en MongoDB vía la API local (un único proyecto, sin control de concurrencia: si dos personas editan lo mismo gana el último en guardar).
- **No se ha probado en un navegador por parte de quien documenta**: se verificó que el código sea sintácticamente válido, que la lógica del modelo AGL/MSL, la migración de datos, el round-trip de GeoJSON y las unidades pasen sus pruebas en Node, y el resto se validó visualmente con las capturas del usuario. Se recomienda una revisión manual completa en Chrome/Firefox antes de entregar.
- **Capas GIBS (satélite del clima):** los nombres de capa no se pudieron verificar contra el servicio activo; si una no carga, ajustar `layer`/`level` en `services/satellite.js`.
- **El perfil de elevación** usa 36 muestras por ruta; picos de terreno entre muestras podrían no reflejarse (el propio panel lo indica).
- **`conflictsFor`** ignora la altitud; para polígonos solo revisa vértices.
- **`services/weather.js`** conserva `CATEGORIES`, `classify` y `fetchGrid` (iconos de clima en el mapa) que ya no se usan en la interfaz.
- La **tabla ICAO** es de ejemplo y Nominatim tiene límites de uso.
- Los ids se generan en el cliente con el formato de la base (`WPT-USR-…`); es válido para un solo usuario local.
- No hay pruebas automatizadas (`npm test`) en el repositorio; las verificaciones fueron scripts puntuales.
# AeroGisFrontEnd
