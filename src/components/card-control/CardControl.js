/**
 * Botón "Capas" del mapa con el selector de mapa base (oscuro / satélite). Emite 'basemap:set'.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';

/** Botón "Capas" (esquina superior derecha) que despliega el selector de mapa base. */
// Abre y cierra el menú flotante de mapas base.
export class CardControl {
  constructor(root) {
    loadCSS(new URL('./CardControl.css', import.meta.url));
    this.root = root;
    this.open = false;
    this.base = 'dark';
    root.className = 'card-control';
    root.innerHTML = '';
    root.appendChild(html(`<button class="cc-btn" aria-expanded="false">${icon('layers', 20)}<span>Capas</span></button>`));
    this.panel = html(`
      <div class="cc-panel hidden">
        <button class="cc-base" data-base="satellite"><span class="cc-thumb cc-thumb--sat"></span><span class="cc-name">Satélite</span></button>
        <button class="cc-base" data-base="dark"><span class="cc-thumb cc-thumb--dark"></span><span class="cc-name">Oscuro</span></button>
      </div>`);
    root.appendChild(this.panel);

    root.querySelector('.cc-btn').addEventListener('click', (e) => {
      this.open = !this.open;
      this.panel.classList.toggle('hidden', !this.open);
      e.currentTarget.setAttribute('aria-expanded', String(this.open));
    });
    this.panel.querySelectorAll('.cc-base').forEach((b) =>
      b.addEventListener('click', () => this.select(b.dataset.base)));
    this.paint();
  }

  // Elige el mapa base y avisa al mapa ('basemap:set').
  select(id) {
    this.base = id;
    this.paint();
    bus.emit('basemap:set', { id });
  }

  // Marca visualmente la opción activa.
  paint() {
    this.panel.querySelectorAll('.cc-base').forEach((b) => b.classList.toggle('is-active', b.dataset.base === this.base));
  }
}
