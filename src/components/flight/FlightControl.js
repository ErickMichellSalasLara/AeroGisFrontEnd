/**
 * Controles de la animación del avión: barra de progreso, km recorridos, tiempo restante, pausa/continuar, velocidad y detener.
 * Solo escucha 'flight:progress' (lo emite Map.js) y emite 'flight:pause|resume|speed|restart|stop'.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { esc } from '../../js/core/dom.js';

const SPEEDS = [0.5, 1, 2, 4];
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min` : `${Math.max(1, Math.round(m))} min`);

export class FlightControl {
  constructor(root) {
    loadCSS(new URL('./FlightControl.css', import.meta.url));
    this.root = root;
    root.className = 'flight-ctl hidden';
    root.innerHTML = `
      <div class="fc-head"><strong class="fc-title"></strong><button class="fc-x" aria-label="Detener vuelo" title="Detener">■</button></div>
      <div class="fc-bar"><i></i></div>
      <div class="fc-info"><span data-km></span><span data-eta></span></div>
      <div class="fc-btns">
        <button class="btn fc-toggle"></button>
        <div class="fc-speeds" role="group" aria-label="Velocidad">${SPEEDS.map((s) => `<button data-speed="${s}">${s === 0.5 ? '½' : s}×</button>`).join('')}</div>
      </div>`;
    this.q = (s) => root.querySelector(s);
    this.state = null;
    this.q('.fc-x').addEventListener('click', () => bus.emit('flight:stop'));
    this.q('.fc-toggle').addEventListener('click', () => {
      if (!this.state) return;
      bus.emit(this.state.done ? 'flight:restart' : this.state.paused ? 'flight:resume' : 'flight:pause');
    });
    root.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => bus.emit('flight:speed', { mult: Number(b.dataset.speed) })));
    bus.on('flight:progress', (p) => this.paint(p));
  }

  paint(p) {
    this.state = p.active ? p : null;
    this.root.classList.toggle('hidden', !p.active);
    if (!p.active) return;
    this.q('.fc-title').innerHTML = `✈ ${esc(p.label)}`;
    this.q('.fc-bar i').style.width = `${(p.progress * 100).toFixed(1)}%`;
    this.q('[data-km]').textContent = `${p.km.toFixed(0)} / ${p.totalKm.toFixed(0)} km`;
    // el tiempo es el REAL a 450 kt (la animación está comprimida)
    this.q('[data-eta]').textContent = p.done ? `Llegada · vuelo de ${fmtMin(p.totalMin)}` : `Quedan ~${fmtMin(p.remainingMin)} (a 450 kt)`;
    this.q('.fc-toggle').textContent = p.done ? '↻ Repetir' : p.paused ? '▶ Continuar' : '⏸ Pausar';
    this.root.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.speed) === p.mult));
  }
}
