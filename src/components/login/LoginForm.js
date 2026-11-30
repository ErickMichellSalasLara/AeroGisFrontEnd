/**
 * Pantalla de inicio de sesión (LoginForm).
 * IMPORTANTE: la autenticación es SIMULADA en el cliente (cualquier correo válido y contraseña de 6+ caracteres). Para conectar un backend real, reemplaza submit() para llamar a tu API y ejecutar onSuccess(usuario) solo si responde bien.
 */
import { bus } from '../../js/core/EventBus.js';
import { loadCSS } from '../../js/core/loadCSS.js';
import { html } from '../../js/core/dom.js';
import { icon } from '../../js/core/icons.js';

/**
 * Pantalla de acceso.
 * NOTA: la autenticación es simulada en cliente (valida formato y crea sesión local).
 * Para producción hay que conectar `onSuccess` a un backend/IdP real.
 */
// Recibe el contenedor y un callback onSuccess({ name, email, remember }) que main.js usa para abrir la app.
export class LoginForm {
  constructor(root, { onSuccess }) {
    loadCSS(new URL('./LoginForm.css', import.meta.url));
    this.root = root;
    this.onSuccess = onSuccess;
    this.showPass = false;
    this.render();
  }

  // Dibuja el formulario (correo, contraseña con ojo, recordarme, olvidé contraseña, Google) y conecta sus eventos.
  render() {
    this.root.innerHTML = '';
    this.root.appendChild(html(`
      <div class="login">
        <section class="login__hero">
          <div class="login__blobs" aria-hidden="true"></div>
          <div class="login__hero-text">
            <h2>Inteligencia Geoespacial para Decisiones más Precisas</h2>
            <p>Plataforma de análisis geográfico aeronáutico para gestionar rutas, waypoints, zonas restringidas y datos meteorológicos.</p>
          </div>
        </section>
        <section class="login__panel">
          <form class="login__form" novalidate>
            <h1>¡Bienvenido de Vuelta!</h1>
            <p class="login__lead">Accede a <strong>Aero-GIS Interactivo</strong>, tu espacio de análisis geográfico y explora información aeronáutica en tiempo real.</p>

            <div class="field">
              <label class="field__label" for="login-email">Email</label>
              <input class="input" id="login-email" type="email" placeholder="Ingresa tu Email" autocomplete="email" />
              <span class="field__error" data-err="email"></span>
            </div>
            <div class="field">
              <label class="field__label" for="login-pass">Contraseña</label>
              <div class="login__pass">
                <input class="input" id="login-pass" type="password" placeholder="Ingresa tu Contraseña" autocomplete="current-password" />
                <button type="button" class="login__eye" aria-label="Mostrar contraseña">${icon('eye', 16)}</button>
              </div>
              <span class="field__error" data-err="pass"></span>
            </div>

            <div class="login__row">
              <label class="check"><input type="checkbox" id="login-remember" /><span>Recuérdame</span></label>
              <button type="button" class="login__link" data-action="forgot">¿Olvidaste tu Contraseña?</button>
            </div>

            <button type="submit" class="btn btn--primary btn--pill login__submit">Iniciar Sesión</button>

            <div class="login__divider"><span>O continuar con</span></div>

            <button type="button" class="btn btn--pill login__google" data-action="google">
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.4-4.7 7l7.3 5.7c4.3-4 6.8-9.9 6.8-17.2z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.7 2.3-8.6 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
              <span>Continuar con Google</span>
            </button>
          </form>
        </section>
      </div>`));

    const $ = (s) => this.root.querySelector(s);
    this.email = $('#login-email');
    this.pass = $('#login-pass');
    this.remember = $('#login-remember');

    $('.login__eye').addEventListener('click', (e) => {
      this.showPass = !this.showPass;
      this.pass.type = this.showPass ? 'text' : 'password';
      e.currentTarget.innerHTML = icon(this.showPass ? 'eyeOff' : 'eye', 16);
    });
    $('[data-action="forgot"]').addEventListener('click', () =>
      bus.emit('toast', { message: 'La recuperación de contraseña requiere un backend (no disponible en el prototipo).', type: 'info' }));
    $('[data-action="google"]').addEventListener('click', () =>
      bus.emit('toast', { message: 'El acceso con Google requiere configurar OAuth (no disponible en el prototipo).', type: 'info' }));
    $('form').addEventListener('submit', (e) => { e.preventDefault(); this.submit(); });
  }

  // Muestra u oculta el mensaje de error de un campo.
  setError(field, msg) {
    const input = field === 'email' ? this.email : this.pass;
    input.classList.toggle('is-invalid', !!msg);
    this.root.querySelector(`[data-err="${field}"]`).textContent = msg || '';
  }

  // Valida los campos y, si son correctos, llama a onSuccess. >>> Aquí se conecta la API de autenticación. <<<
  submit() {
    const email = this.email.value.trim();
    const pass = this.pass.value;
    let ok = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { this.setError('email', 'Ingresa un email válido.'); ok = false; } else this.setError('email', '');
    if (pass.length < 6) { this.setError('pass', 'La contraseña debe tener al menos 6 caracteres.'); ok = false; } else this.setError('pass', '');
    if (!ok) return;

    const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
    const name = local.split(' ').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Usuario';
    this.onSuccess({ email, name, role: 'Rol Asignado' }, this.remember.checked);
  }
}
