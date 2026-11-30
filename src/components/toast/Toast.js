/**
 * Avisos temporales. Cualquier parte de la app muestra uno con bus.emit('toast', { message, type: 'success'|'error'|'warning'|'info', duration }).
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html, esc } from '../../js/core/dom.js';

/** Notificaciones efímeras. Escucha bus 'toast' {message, type: info|success|error|warning}. */
export class Toast {
  constructor(root) {
    loadCSS(new URL('./Toast.css', import.meta.url));
    this.root = root;
    this.root.className = 'toast-stack';
    bus.on('toast', (p) => this.show(p));
  }

  // Crea el aviso, lo agrega al contenedor y lo retira solo al cumplirse duration (ms).
  show({ message, type = 'info', duration = 4200 }) {
    const el = html(`<div class="toast toast--${type}" role="status">${esc(message)}</div>`);
    this.root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-in'));
    setTimeout(() => {
      el.classList.remove('is-in');
      setTimeout(() => el.remove(), 250);
    }, duration);
  }
}
