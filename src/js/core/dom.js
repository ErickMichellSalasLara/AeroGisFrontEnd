/**
 * Utilidades pequeñas de DOM compartidas por los componentes.
 */
// Convierte un texto HTML en un elemento DOM (devuelve el primer elemento del texto).
export function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content.firstElementChild;
}

// Escapa caracteres especiales de HTML. OBLIGATORIO al insertar texto que venga del usuario, de archivos
// importados o de una base de datos dentro de plantillas HTML (evita inyección de código / XSS).
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Rellena con ceros a la izquierda: pad(5) -> "05" (para nombres como WP-05 y horas 09:00Z).
export const pad = (n) => String(n).padStart(2, '0');
