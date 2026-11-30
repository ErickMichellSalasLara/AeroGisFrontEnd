/**
 * Perfil de elevación de la ruta seleccionada: terreno (muestreado cada tramo) vs. altitud MSL de vuelo, con alerta cuando el avión
 * quedaría por debajo del terreno o de la separación mínima (MIN_CLEARANCE_FT), y slider de viento por hora.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc, pad } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';
import { store, MIN_CLEARANCE_FT } from '../../js/core/store.js';
import { cumulativeKm, samplePath } from '../../js/core/geo.js';
import { ftToUnit, unitLabel, fmtAlt } from '../../js/core/units.js';
import { fetchElevationsFt } from '../../js/services/elevation.js';
import { fetchHourly } from '../../js/services/weather.js';

// Dimensiones del lienzo SVG y márgenes del área de trazado.
const W = 600;
const H = 210;
const M = { l: 50, r: 16, t: 12, b: 32 };

// Calcula un paso "redondo" (1, 2, 5 x 10^n) para las marcas del eje vertical.
function niceStep(v) {
  const pow = 10 ** Math.floor(Math.log10(v || 1));
  return ([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= v)) || 10 * pow;
}

/**
 * Panel inferior: perfil de elevación de la ruta.
 * - Área gris: terreno (MSL) bajo la ruta.
 * - Línea verde: altitud de vuelo (MSL) = terreno + altura AGL, o altitud fija, en cada waypoint.
 * - Tramos en rojo: la ruta queda por debajo del terreno.
 */
// Se abre con el evento 'profile:open' (ruta seleccionada); se cierra con el botón de cerrar o si la ruta se elimina del store.
export class ElevationProfile {
  constructor(root) {
    loadCSS(new URL('./ElevationProfile.css', import.meta.url));
    this.root = root;
    root.className = 'profile-wrap';
    this.routeId = null;
    this.token = 0;
    this.hour = 0;
    this.hourly = null;
    this.last = null;
    this.elevCache = new Map();
    this.el = html('<section class="profile hidden" aria-label="Perfil de elevación"></section>');
    root.appendChild(this.el);

    bus.on('profile:open', ({ routeId }) => this.open(routeId));
    bus.on('store:change', (c) => {
      if (!this.routeId) return;
      if (!store.get('route', this.routeId)) return this.close();
      if (c.kind === 'waypoint' || c.kind === 'route' || c.kind === 'all') this.open(this.routeId);
    });
    bus.on('units:change', () => { if (this.routeId && this.last) this.drawChart(...this.last); });
  }

  // Oculta el panel.
  close() {
    this.routeId = null;
    this.last = null;
    this.token++;
    this.el.classList.add('hidden');
  }

  // Muestrea la ruta, consulta elevaciones del terreno (36 muestras) y dibuja el perfil.
  async open(routeId) {
    const route = store.get('route', routeId);
    if (!route) return;
    this.routeId = routeId;
    const my = ++this.token;
    const s = store.routeStats(route);
    if (s.latlngs.length < 2) return this.close();

    this.el.classList.remove('hidden');
    this.renderShell(route);
    this.el.querySelector('.profile__chart').innerHTML = '<p class="profile__msg">Calculando perfil de terreno…</p>';

    const samples = samplePath(s.latlngs, 36);
    const sig = JSON.stringify(s.latlngs.map((p) => p.map((v) => +v.toFixed(5))));
    let elev = this.elevCache.get(sig) || null;
    if (!elev) {
      try { elev = await fetchElevationsFt(samples); this.elevCache.set(sig, elev); } catch { elev = null; }
      if (my !== this.token) return;
    }
    this.last = [s, samples, elev];
    this.drawChart(s, samples, elev);

    this.hourly = null;
    try { this.hourly = await fetchHourly(s.mid.lat, s.mid.lng); } catch { this.hourly = null; }
    if (my !== this.token) return;
    this.paintWx();
  }

  // Estructura del panel: título, indicadores y contenedor del gráfico.
  renderShell(route) {
    const h = new Date().getUTCHours();
    this.el.innerHTML = `
      <header class="profile__head">
        <h3>Perfil de Elevación [Ruta ${esc(route.name)}]</h3>
        <span class="profile__clear" data-clear></span>
        <button class="profile__close" aria-label="Cerrar">${icon('close', 14)}</button>
      </header>
      <div class="profile__chart"></div>
      <footer class="profile__foot">
        <strong>Información Meteorológica</strong>
        <div class="profile__time">
          <span>${pad(h)}:00Z</span>
          <input class="slider" type="range" min="0" max="4" step="1" value="${this.hour}" aria-label="Hora de pronóstico" />
          <span>${pad((h + 4) % 24)}:00Z</span>
        </div>
        <span class="profile__wxtext" data-wxtext></span>
      </footer>`;
    this.el.querySelector('.profile__close').addEventListener('click', () => this.close());
    const range = this.el.querySelector('.slider');
    const fill = () => range.style.setProperty('--fill', `${(range.value / 4) * 100}%`);
    fill();
    range.addEventListener('input', () => { this.hour = +range.value; fill(); this.paintWx(); });
  }

  // Muestra el viento de la hora elegida con el slider.
  paintWx() {
    const out = this.el.querySelector('[data-wxtext]');
    if (!out) return;
    if (!this.hourly) { out.textContent = 'Pronóstico no disponible'; return; }
    const i = Math.min(this.hour, this.hourly.kt.length - 1);
    out.textContent = `Viento ${this.hourly.kt[i]}kt ${this.hourly.dir[i]} @ ${this.hourly.times[i].slice(11, 16)}Z`;
  }

  // Dibuja el SVG: área del terreno, línea de vuelo (rojo donde queda bajo el terreno) y waypoints.
  drawChart(s, samples, elev) {
    const u = ftToUnit;
    const lab = unitLabel();
    const total = Math.max(s.distanceKm, 0.1);
    const cum = cumulativeKm(s.latlngs);
    const routePts = s.pts.map((p, i) => ({ d: cum[i], alt: store.mslFt(p), name: p.name, mode: p.altMode }));

    // altitud de vuelo interpolada linealmente entre waypoints
    const altAt = (d) => {
      for (let i = 1; i < routePts.length; i++) {
        if (d <= routePts[i].d || i === routePts.length - 1) {
          const a = routePts[i - 1];
          const b = routePts[i];
          const t = b.d === a.d ? 0 : Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d)));
          return a.alt + (b.alt - a.alt) * t;
        }
      }
      return routePts[0].alt;
    };
    const clear = elev ? samples.map((p, i) => altAt(p.dist) - elev[i]) : null;

    const maxData = Math.max(u(1000), ...(elev || [0]).map(u), ...routePts.map((p) => u(p.alt)));
    const yStep = niceStep(maxData / 4);
    const yMax = Math.ceil(maxData / yStep) * yStep;
    const xs = (d) => M.l + (d / total) * (W - M.l - M.r);
    const ys = (v) => H - M.b - (Math.max(0, v) / yMax) * (H - M.t - M.b);

    let grid = '';
    for (let v = 0; v <= yMax + 1e-6; v += yStep) {
      grid += `<line x1="${M.l}" x2="${W - M.r}" y1="${ys(v)}" y2="${ys(v)}" class="pf-grid"/><text x="${M.l - 6}" y="${ys(v) + 3}" class="pf-tick" text-anchor="end">${Math.round(v).toLocaleString('es-MX')}</text>`;
    }
    const xStep = niceStep(total / 6);
    for (let d = 0; d <= total + 0.001; d += xStep) {
      grid += `<text x="${xs(d)}" y="${H - M.b + 14}" class="pf-tick" text-anchor="middle">${+d.toFixed(2)}</text>`;
    }

    let terrain = '';
    if (elev) {
      const line = samples.map((p, i) => `${xs(p.dist).toFixed(1)},${ys(u(elev[i])).toFixed(1)}`).join(' L');
      terrain = `<path class="pf-terrain" d="M${xs(0)},${ys(0)} L${line} L${xs(total)},${ys(0)} Z"/>`;
    }
    const routeLine = routePts.map((p) => `${xs(p.d).toFixed(1)},${ys(u(p.alt)).toFixed(1)}`).join(' L');
    let bad = '';
    if (clear) {
      for (let i = 1; i < samples.length; i++) {
        if (clear[i - 1] < 0 || clear[i] < 0) {
          bad += `M${xs(samples[i - 1].dist).toFixed(1)},${ys(u(altAt(samples[i - 1].dist))).toFixed(1)} L${xs(samples[i].dist).toFixed(1)},${ys(u(altAt(samples[i].dist))).toFixed(1)} `;
        }
      }
    }
    const dots = routePts.map((p) => `<circle cx="${xs(p.d)}" cy="${ys(u(p.alt))}" r="5" class="pf-dot"><title>${esc(p.name)}: ${fmtAlt(p.alt)} MSL (${p.mode === 'agl' ? 'AGL' : 'fija'})</title></circle>`).join('');

    this.el.querySelector('.profile__chart').innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Perfil de elevación de la ruta">
        ${grid}${terrain}
        <path class="pf-route" d="M${routeLine}"/>${bad ? `<path class="pf-bad" d="${bad}"/>` : ''}${dots}
        <text x="${(M.l + W - M.r) / 2}" y="${H - 4}" class="pf-axis" text-anchor="middle">Distancia km</text>
        <text transform="translate(12 ${(H - M.b + M.t) / 2}) rotate(-90)" class="pf-axis" text-anchor="middle">Altura ${lab}</text>
      </svg>
      ${elev ? '' : '<p class="profile__msg profile__msg--warn">No se pudo obtener el terreno; se muestran solo las altitudes de la ruta.</p>'}`;

    const badge = this.el.querySelector('[data-clear]');
    if (clear) {
      const min = Math.min(...clear);
      const level = min < 0 ? 'bad' : min < MIN_CLEARANCE_FT ? 'warn' : 'ok';
      badge.className = `profile__clear is-${level}`;
      badge.textContent = level === 'bad' ? `⚠ La ruta queda bajo el terreno (${fmtAlt(min)})`
        : level === 'warn' ? `⚠ Separación mín. sobre el terreno: ${fmtAlt(min)} (menor a ${fmtAlt(MIN_CLEARANCE_FT)})`
          : `Separación mín. sobre el terreno: ${fmtAlt(min)}`;
      badge.title = 'Calculado con 36 muestras a lo largo de la ruta; picos entre muestras podrían no reflejarse.';
    } else {
      badge.textContent = '';
    }
  }
}
