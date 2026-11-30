/**
 * PUNTO DE ENTRADA — ensambla los componentes.
 *
 * Flujo: si hay sesión guardada se abre la app; si no, se muestra el login. Cada componente recibe el
 * contenedor del index.html donde se va a pintar. Los componentes se comunican entre sí por el bus de eventos
 * (js/core/EventBus.js) y comparten los datos mediante el store (js/core/store.js).
 *
 * >>> Punto de integración con autenticación: ver showLogin() (el login actual es simulado). <<<
 */
import { Toast } from './components/toast/Toast.js';
import { Modal } from './components/modal/Modal.js';
import { LoginForm } from './components/login/LoginForm.js';
import { Header } from './components/header/Header.js';
import { Sidebar } from './components/sidebar/Sidebar.js';
import { MapView } from './components/map/Map.js';
import { CardControl } from './components/card-control/CardControl.js';
import { DrawToolbar } from './components/draw-toolbar/DrawToolbar.js';
import { InfoCards } from './components/info-cards/InfoCards.js';
import { startTerrainSync } from './js/services/terrainSync.js';
import { ElevationProfile } from './components/elevation-profile/ElevationProfile.js';
import { Planner } from './components/planner/Planner.js';
import { FlightControl } from './components/flight/FlightControl.js';
import { startDbSync } from './js/services/dbSync.js';

// Clave donde se guarda la sesión simulada (localStorage si marcó "Recuérdame", si no sessionStorage).
const SESSION_KEY = 'aerogis.session';
// Atajo para obtener un elemento por id.
const $ = (id) => document.getElementById(id);

// Funciones de sesión. En producción deben apoyarse en un token/cookie emitido por el backend, no en datos locales.
function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
}
function saveSession(user, remember) {
  try { (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(user)); } catch { /* sin almacenamiento */ }
}
function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
}

// Arranca la aplicación principal. El ORDEN importa: el contenedor debe ser visible antes de crear el mapa.
function startApp(user) {
  $('login-root').classList.add('hidden');
  $('app').classList.remove('hidden'); // el mapa necesita contenedor visible para medir su tamaño

  // Barra superior: búsqueda, switch de unidades, reloj Zulu y usuario.
  new Header($('header-root'), { user, onLogout: () => { clearSession(); location.reload(); } });
  // Panel lateral: gestor de capas, imagen satelital y lista de elementos.
  new Sidebar($('sidebar-root'));
  // Mapa Leaflet (renderiza el store y gestiona el dibujo).
  new MapView($('map-root'));
  // Botón "Capas" con el selector de mapa base.
  new CardControl($('card-control-root'));
  // Panel "Planificar ruta": origen/destino -> motor de Python (vía PHP) -> resultado en el mapa.
  new Planner($('planner-root'));
  // Barra de herramientas de dibujo + importar/exportar GeoJSON.
  new DrawToolbar($('toolbar-root'));
  // Tarjetas de detalle de lo seleccionado.
  new InfoCards($('info-root'));
  // Panel inferior con el perfil de elevación de la ruta.
  new ElevationProfile($('profile-root'));
  // Controles de la animación del avión (aparecen al simular un vuelo).
  new FlightControl($('flight-root'));
  // Mantiene actualizada la elevación del terreno de cada waypoint.
  startTerrainSync();
  // Guarda en MongoDB (vía la API de Node) todo lo que se cree, edite o borre, y carga lo guardado al abrir.
  startDbSync();
}

// Muestra el login. AQUÍ se conecta la autenticación real: en onSuccess llamar al backend/IdP antes de abrir la app.
function showLogin() {
  $('login-root').classList.remove('hidden');
  new LoginForm($('login-root'), {
    onSuccess: (user, remember) => { saveSession(user, remember); startApp(user); },
  });
}

// Componentes globales (avisos y diálogos) disponibles antes de mostrar login o app.
new Toast($('toast-root'));
new Modal($('modal-root'));

// Si ya hay sesión se entra directo; si no, se pide login.
const user = readSession();
if (user) startApp(user);
else showLogin();
