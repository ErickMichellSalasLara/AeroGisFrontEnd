/**
 * SERVICIO: planificador de rutas.
 *   - Catálogo (waypoints, rutas, geocercas): GET a la API de Node (MongoDB).
 *   - Cálculo: POST al puente PHP, que consulta el motor de Python.
 * Pantalla -> Planner.js -> planApi.js -> (Node | PHP -> Python)
 */
export const PLAN_API = {
  NODE_API: 'http://localhost:8000/api',                       // backend Node (npm run dev)
  PHP_URL: 'http://localhost:8080/conectar_python.php',        // puente PHP (php -S localhost:8080)
  TIMEOUT_MS: 15000,
};

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// fetch con tiempo límite y mensajes de error claros para el usuario.
export async function fetchJson(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PLAN_API.TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    let data = null;
    try { data = await res.json(); } catch { /* respuesta sin JSON */ }
    if (!res.ok) throw new ApiError(data?.error || `Error HTTP ${res.status}`, res.status);
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') throw new ApiError('El servidor tardó demasiado en responder.');
    throw new ApiError(`No se pudo conectar con ${new URL(url).host}. ¿Está encendido? (revisa también CORS).`);
  } finally {
    clearTimeout(timer);
  }
}

// Trae TODA una colección de la API de Node (de 500 en 500).
export async function fetchCollection(name, query = '') {
  const items = [];
  for (let skip = 0; ; skip += 500) {
    const page = await fetchJson(`${PLAN_API.NODE_API}/${name}?${query}limit=500&skip=${skip}`);
    items.push(...page.items);
    if (page.items.length < 500) return items;
  }
}

// Lo dibujado a mano en el mapa lleva fuente: 'manual'. Esos waypoints y rutas NO forman parte de la red de navegación
// (el planificador solo ofrece la red base); las geocercas manuales sí cuentan como zonas "No Volar".
const esBase = (doc) => doc.fuente !== 'manual';

/** Waypoints y rutas guardadas de la red base, y todas las geocercas, de la base de datos. */
export async function loadCatalog() {
  const [waypoints, rutas, geocercas] = await Promise.all(['waypoints', 'rutas', 'geocercas'].map((c) => fetchCollection(c)));
  return { waypoints: waypoints.filter(esBase), rutas: rutas.filter(esBase), geocercas };
}

/** Zonas aéreas de la base (CTR, militares, seguridad) para la capa del mapa. Las dibujadas a mano ya se pintan desde el store. */
export const loadGeofences = async () => (await fetchCollection('geocercas')).filter(esBase);

/**
 * Pide al puente PHP (y este a Python) la ruta entre dos waypoints (_id o nombre).
 * evitar = true: el motor descarta los tramos que cruzan zonas restringidas (bases militares y seguridad).
 */
export function planRoute(origen, destino, { evitar = true } = {}) {
  return fetchJson(PLAN_API.PHP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ origen, destino, evitar_geocercas: evitar }),
  });
}
