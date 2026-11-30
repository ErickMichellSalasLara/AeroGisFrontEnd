/**
 * Barra superior: buscador (coordenadas, waypoint, ICAO o lugar), switch de unidades m/ft, reloj ZULU (UTC) y menú de usuario.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { resolveQuery } from '../../js/services/search.js';
import { units, setUnit } from '../../js/core/units.js';

// Recibe el contenedor y { user, onLogout } desde main.js.
export class Header {
  constructor(root, { user, onLogout }) {
    loadCSS(new URL('./Header.css', import.meta.url));
    this.root = root;
    this.user = user;
    this.onLogout = onLogout;
    this.render();
    this.tick();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  // Dibuja la barra. El switch de unidades usa botones con [data-unit] y llama a setUnit (emite 'units:change').
  render() {
    const initials = this.user.name.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'U';
    this.root.className = 'header';
    this.root.innerHTML = '';
    this.root.appendChild(html(`
      <div class="header__inner">
        <span class="header__brand">AERO-GIS INTERACTIVO</span>
        <form class="header__search" role="search">
          <span class="header__search-icon">${icon('search', 15)}</span>
          <input type="search" placeholder="Buscar Lat/Long, Waypoint, ICAO (ej. MNAS)..." aria-label="Buscar" />
        </form>
        <div class="header__spacer"></div>
        <div class="header__units" role="group" aria-label="Unidad de medida de altura">
          <button data-unit="m" title="Metros">m</button>
          <button data-unit="ft" title="Pies">ft</button>
        </div>
        <div class="header__db" data-db data-state="connecting" title="Conectando con la base de datos…"><i></i><span>BD</span></div>
        <div class="header__clock" title="Hora UTC">${icon('clock', 14)}<span data-clock>--:--:--</span><span>ZULU</span></div>
        <div class="header__user">
          <button class="header__user-btn" aria-haspopup="true">
            <span class="header__avatar">${esc(initials)}</span>
            <span class="header__user-text"><strong>${esc(this.user.name)}</strong><small>${esc(this.user.role)}</small></span>
          </button>
          <div class="header__menu hidden"><button data-logout>${icon('logout', 14)} Cerrar sesión</button></div>
        </div>
      </div>`));

    this.clock = this.root.querySelector('[data-clock]');
    // Indicador de la base de datos: verde = conectada, ámbar = guardando, rojo = sin conexión (evento 'db:status' de dbSync.js).
    const dbChip = this.root.querySelector('[data-db]');
    const DB_TEXT = { connecting: 'Conectando con la base de datos…', online: 'Base de datos conectada: todo está guardado', saving: 'Guardando cambios en la base de datos…', offline: 'Sin conexión con la base de datos: los cambios se guardan en este navegador' };
    bus.on('db:status', ({ state, detail }) => { dbChip.dataset.state = state; dbChip.title = DB_TEXT[state] + (detail ? ` (${detail})` : ''); });
    this.input = this.root.querySelector('input');
    const menu = this.root.querySelector('.header__menu');

    this.root.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => setUnit(b.dataset.unit)));
    const paintUnits = () => this.root.querySelectorAll('[data-unit]').forEach((b) => {
      const on = b.dataset.unit === units.system;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    paintUnits();
    bus.on('units:change', paintUnits);

    this.root.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); this.search(); });
    this.root.querySelector('.header__user-btn').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
    document.addEventListener('click', () => menu.classList.add('hidden'));
    this.root.querySelector('[data-logout]').addEventListener('click', () => this.onLogout());
  }

  // Actualiza el reloj en hora Zulu (UTC); se llama cada segundo.
  tick() {
    this.clock.textContent = new Date().toISOString().slice(11, 19);
  }

  // Resuelve el texto con resolveQuery y pide al mapa centrarse ('map:flyTo'); si es un waypoint también lo selecciona.
  async search() {
    const q = this.input.value;
    this.root.classList.add('is-searching');
    try {
      const r = await resolveQuery(q);
      bus.emit('map:flyTo', { lat: r.lat, lng: r.lng, zoom: r.zoom, label: r.label });
      if (r.ref) bus.emit('select', r.ref);
    } catch (err) {
      bus.emit('toast', { message: err.message, type: 'error' });
    } finally {
      this.root.classList.remove('is-searching');
    }
  }
}
