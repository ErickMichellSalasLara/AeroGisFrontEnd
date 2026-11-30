/**
 * Carga la hoja de estilos de un componente una sola vez (cada componente trae su propio .css junto a su .js).
 */
// Rutas de CSS ya cargadas, para no duplicar <link> si el componente se crea varias veces.
const loaded = new Set();

/** Inyecta una hoja de estilos una sola vez. Uso: loadCSS(new URL('./X.css', import.meta.url)) */
// Ejemplo de uso dentro de un componente:  loadCSS(new URL('./MiComponente.css', import.meta.url))
export function loadCSS(url) {
  const href = url.href ?? String(url);
  if (loaded.has(href)) return;
  loaded.add(href);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}
