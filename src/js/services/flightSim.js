/**
 * SIMULACIÓN DE VUELO: un avión recorre una ruta (lista de [lat, lng]) a velocidad constante.
 *
 *  - buildTrack(latlngs)     -> pista con distancias acumuladas (km)
 *  - pointAt(track, km)      -> { lat, lng, heading } del punto situado a `km` desde el origen (rumbo en grados, 0 = norte)
 *  - FlightSim               -> reloj de animación (play / pausa / velocidad) que llama a onFrame en cada cuadro
 *
 * La animación está "comprimida": una ruta de ~1,000 km dura unos 16 s en pantalla (60 km por segundo), con mínimo
 * de 6 s y máximo de 25 s. Los km recorridos y el tiempo restante que se muestran son los REALES a 450 kt.
 * No depende de Leaflet ni del DOM, por eso se puede probar con Node.
 */
const R = 6371.0088; // radio medio de la Tierra (km)
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Cruce de velocidad realista usado para estimar el tiempo de vuelo (nudos). */
export const CRUISE_KT = 450;
export const KM_PER_NM = 1.852;

/** Distancia ortodrómica (haversine) entre dos puntos [lat, lng], en km. */
export function distKm(a, b) {
  const s = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Rumbo inicial de a hacia b, en grados 0-360 (0 = norte, 90 = este). */
export function bearing(a, b) {
  const [p1, p2, dl] = [rad(a[0]), rad(b[0]), rad(b[1] - a[1])];
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// Punto a la fracción f (0..1) del arco de círculo máximo entre a y b.
function lerpGreatCircle(a, b, f) {
  const d = distKm(a, b) / R;
  if (d < 1e-9) return [a[0], a[1]];
  const [p1, l1, p2, l2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])];
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
  const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
  const z = A * Math.sin(p1) + B * Math.sin(p2);
  return [deg(Math.atan2(z, Math.hypot(x, y))), deg(Math.atan2(y, x))];
}

/** Pista de vuelo: puntos + distancia acumulada. Lanza Error si no hay al menos 2 puntos distintos. */
export function buildTrack(latlngs) {
  const pts = latlngs.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distKm(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1] || 0;
  if (pts.length < 2 || total <= 0) throw new Error('La ruta necesita al menos 2 puntos distintos para simular el vuelo.');
  return { pts, cum, total };
}

/** Posición y rumbo a `km` kilómetros del origen (se limita a [0, total]). */
export function pointAt(track, km) {
  const d = Math.min(Math.max(km, 0), track.total);
  let i = 1;
  while (i < track.cum.length - 1 && track.cum[i] < d) i++;
  const a = track.pts[i - 1];
  const b = track.pts[i];
  const seg = track.cum[i] - track.cum[i - 1] || 1;
  const f = (d - track.cum[i - 1]) / seg;
  const [lat, lng] = lerpGreatCircle(a, b, f);
  // en el punto final el rumbo hacia `b` no está definido: se usa el del último tramo
  const heading = distKm([lat, lng], b) < 1e-6 ? bearing(a, b) : bearing([lat, lng], b);
  return { lat, lng, heading, segment: i - 1 };
}

/** Tramo ya recorrido hasta `km` (vértices anteriores + posición actual), para dibujar la estela del avión. */
export function pathUpTo(track, km) {
  const p = pointAt(track, km);
  return [...track.pts.filter((_, i) => track.cum[i] < km), [p.lat, p.lng]];
}

/** Duración de la animación en segundos para una distancia (comprimida: 60 km/s, entre 6 y 25 s). */
export const animationSeconds = (totalKm) => Math.min(25, Math.max(6, totalKm / 60));

/** Tiempo real de vuelo (minutos) para recorrer `km` a 450 kt. */
export const flightMinutes = (km) => (km / (CRUISE_KT * KM_PER_NM)) * 60;

/**
 * Reloj de la animación. `onFrame({ km, progress, heading, lat, lng, done })` se llama en cada cuadro;
 * `onEnd()` al llegar. `raf` y `now` se pueden inyectar (pruebas); por defecto usan requestAnimationFrame y performance.now.
 */
export class FlightSim {
  constructor(track, { onFrame, onEnd, raf, now } = {}) {
    this.track = track;
    this.onFrame = onFrame || (() => {});
    this.onEnd = onEnd || (() => {});
    this.raf = raf || ((fn) => requestAnimationFrame(fn));
    this.now = now || (() => performance.now());
    this.kmPerSec = track.total / animationSeconds(track.total);
    this.mult = 1;      // multiplicador de velocidad (0.5x, 1x, 2x, 4x)
    this.km = 0;
    this.paused = false;
    this.stopped = true;
    this.last = 0;
    this.token = 0;     // invalida bucles anteriores al detener/reiniciar
  }

  get progress() { return this.km / this.track.total; }

  start() {
    this.stopped = false;
    this.paused = false;
    this.km = 0;
    this.last = this.now();
    this.emit();
    this.loop(++this.token);
  }

  pause() { this.paused = true; }
  resume() { if (this.stopped || !this.paused) return; this.paused = false; this.last = this.now(); }
  setSpeed(mult) { this.mult = mult; }
  stop() { this.stopped = true; this.token++; }

  emit() {
    const p = pointAt(this.track, this.km);
    this.onFrame({ km: this.km, progress: this.progress, heading: p.heading, lat: p.lat, lng: p.lng, done: this.km >= this.track.total });
  }

  loop(token) {
    this.raf(() => {
      if (token !== this.token || this.stopped) return;
      const t = this.now();
      if (!this.paused) {
        this.km = Math.min(this.track.total, this.km + ((t - this.last) / 1000) * this.kmPerSec * this.mult);
        this.emit();
        if (this.km >= this.track.total) { this.stopped = true; this.onEnd(); return; }
      }
      this.last = t;
      this.loop(token);
    });
  }
}
